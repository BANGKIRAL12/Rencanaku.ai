import { and, asc, eq } from "drizzle-orm";
import type { ModelMessage } from "ai";
import { logger } from "@/lib/logger";
import {
  listProjectAttachments,
  setAttachmentSummary,
  type AttachmentRow,
} from "@/server/db/attachments";
import type { AppDatabase } from "@/server/db/client";
import {
  getStageConversationSummary,
  listProjectDecisions,
  saveStageConversationSummary,
  type DecisionRecordMap,
} from "@/server/db/decisions";
import { documents, features, messages, projects } from "@/server/db/schema";
import {
  getGeneralSettings,
  type GatewayRuntimeConfig,
} from "@/server/db/settings";
import {
  normalizeProjectStage,
  type ProjectStage,
} from "@/types/project";
import {
  getRoleDefinition,
  summarizeAttachmentWithGateway,
  summarizeConversationWithGateway,
  type AiRoleId,
} from "./roles";
import { estimateMessagesTokens, estimateTextTokens } from "./runs";

export const DEFAULT_RECENT_MESSAGES_LIMIT = 10;
export const RAW_ATTACHMENT_STAGES: ReadonlySet<ProjectStage> = new Set([
  "analisis",
  "fitur",
]);
export const MAX_SUMMARY_CHUNK_TOKENS = 2500;
export const MAX_SUMMARY_CHARS_FALLBACK = 600;

export interface ContextMessageItem {
  id: string;
  seq: number;
  role: "user" | "assistant";
  kind: "text" | "card";
  cardType: string | null;
  contentMd: string;
  superseded: boolean;
  interrupted: boolean;
  attachments?: AttachmentRow[];
}

export interface ContextLockedFeature {
  code: string;
  name: string;
  description: string;
  category: string;
  tier: string;
  effort: string;
}

export interface ContextParentDoc {
  type: "prd" | "plan" | "design" | "agents";
  contentMd: string;
}

export interface BuildContextOptions {
  db: AppDatabase;
  projectId: string;
  role: AiRoleId;
  modelId: string;
  stage?: ProjectStage;
  /** Pesan yang sedang dikirim saat ini (untuk penentuan teks mentah lampiran). */
  originMessageId?: string | null;
  /** Referensi bagian PRD/kode fitur untuk tahap prompts (mis. ["F-001", "Bagian 8"]). */
  prdRefs?: ReadonlyArray<string>;
  /** Override anggaran token input (default dibaca dari Pengaturan Umum). */
  budgetOverride?: number;
  /** Jumlah pesan terakhir yang dipertahankan utuh (default 10). */
  recentMessagesLimit?: number;
  /** Instruksi tambahan khusus peran/tahap. */
  extraSystemInstruction?: string;
  /** Override konfigurasi gateway (berguna untuk tes). */
  configOverride?: GatewayRuntimeConfig;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  /** Override opsional fungsi peringkas percakapan untuk tes unit. */
  summarizeConversation?: (input: {
    previousSummary: string | null;
    transcript: string;
  }) => Promise<string>;
  /** Override opsional fungsi peringkas lampiran untuk tes unit. */
  summarizeAttachment?: (input: {
    attachment: AttachmentRow;
  }) => Promise<string>;
  /** Opsi menyimpan ringkasan baru ke tabel `decisions` (default true). */
  persistSummary?: boolean;
  now?: Date;
}

export interface BuiltRoleContext {
  role: AiRoleId;
  stage: ProjectStage;
  system: string;
  messages: ModelMessage[];
  lockedDecisionsBlock: string;
  lockedDecisionsIntact: boolean;
  parentDocsMode: "none" | "full" | "relevant" | "outline";
  summary: string | null;
  summaryUpdated: boolean;
  summarizedMessageCount: number;
  keptMessageCount: number;
  attachmentSummariesCreated: number;
  estimatedTokens: number;
  budget: number;
}

/**
 * Teks mentah lampiran hanya boleh dikirim pada pesan tempat lampiran tersebut
 * dikirim dan pada tahap Analisis atau Fitur (PRD FR-36).
 */
export function shouldSendRawAttachment(input: {
  stage: ProjectStage;
  isOriginMessage: boolean;
}): boolean {
  return input.isOriginMessage && RAW_ATTACHMENT_STAGES.has(input.stage);
}

function sanitizeAttribute(value: string): string {
  return value.replace(/["<>]/g, "");
}

function truncateToTokenBudget(text: string, maxTokens: number): string {
  if (maxTokens <= 0 || !text.trim()) {
    return "";
  }
  if (estimateTextTokens(text) <= maxTokens) {
    return text;
  }

  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  let best = "";
  const suffix = " ...";

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${chars.slice(0, mid).join("").trimEnd()}${suffix}`;
    if (estimateTextTokens(candidate) <= maxTokens) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return best;
}

function extractCompactDecisionValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value.replace(/\s+/g, " ").trim();
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Menyusun blok keputusan terkunci yang ringkas dan stabil dari tabel
 * `decisions` (tanpa kunci `summary_*`) dan fitur `locked = 1`.
 */
export function formatLockedDecisions(
  decisionsMap: DecisionRecordMap,
  lockedFeatures: ReadonlyArray<ContextLockedFeature>
): string {
  const lines: string[] = [];

  const keys = Object.keys(decisionsMap)
    .filter((key) => !key.startsWith("summary_"))
    .sort();

  for (const key of keys) {
    const formatted = extractCompactDecisionValue(decisionsMap[key]);
    if (formatted) {
      lines.push(`- ${key}: ${formatted}`);
    }
  }

  if (lockedFeatures.length > 0) {
    lines.push("- fitur_terkunci:");
    for (const feat of lockedFeatures) {
      lines.push(
        `  - ${feat.code} [${feat.tier}/${feat.effort}] ${feat.name}: ${feat.description}`
      );
    }
  }

  if (lines.length === 0) {
    return "";
  }

  return `<keputusan_terkunci>\n${lines.join("\n")}\n</keputusan_terkunci>`;
}

/**
 * Mengekstrak hanya daftar heading Markdown (untuk fallback saat dokumen induk
 * sendiri melebihi anggaran token).
 */
export function extractMarkdownOutline(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const headings = lines.filter((line) => /^#{1,4}\s+\S/.test(line.trim()));
  return headings.join("\n");
}

interface MarkdownSection {
  headingLine: string;
  body: string;
}

function splitMarkdownSections(markdown: string): MarkdownSection[] {
  const lines = markdown.split(/\r?\n/);
  const sections: MarkdownSection[] = [];
  let currentHeading = "";
  let buffer: string[] = [];

  const flush = (): void => {
    if (currentHeading || buffer.length > 0) {
      sections.push({
        headingLine: currentHeading,
        body: buffer.join("\n").trim(),
      });
    }
    buffer = [];
  };

  for (const line of lines) {
    if (/^#{1,4}\s+\S/.test(line.trim())) {
      flush();
      currentHeading = line.trim();
    } else {
      buffer.push(line);
    }
  }
  flush();

  return sections;
}

/**
 * Mengekstrak daftar heading PRD ditambah bagian-bagian yang dirujuk oleh
 * `prdRefs` (mis. kode fitur `F-001` atau nomor/judul bagian).
 */
export function extractRelevantPrdSections(
  prdMarkdown: string,
  prdRefs: ReadonlyArray<string>
): string {
  const normalizedRefs = prdRefs
    .map((ref) => ref.trim().toLowerCase())
    .filter(Boolean);

  if (normalizedRefs.length === 0) {
    return extractMarkdownOutline(prdMarkdown);
  }

  const sections = splitMarkdownSections(prdMarkdown);
  const outline = extractMarkdownOutline(prdMarkdown);
  const matched: string[] = [];

  for (const section of sections) {
    const haystack = `${section.headingLine}\n${section.body}`.toLowerCase();
    const isMatch = normalizedRefs.some((ref) => haystack.includes(ref));
    if (isMatch) {
      const piece = [section.headingLine, section.body]
        .filter(Boolean)
        .join("\n");
      if (piece) {
        matched.push(piece);
      }
    }
  }

  if (matched.length === 0) {
    return outline;
  }

  return [
    "Struktur heading PRD:",
    outline,
    "",
    "Bagian PRD relevan:",
    matched.join("\n\n"),
  ].join("\n");
}

function selectRelevantParentDocs(
  stage: ProjectStage,
  docsMap: Map<string, string>,
  prdRefs: ReadonlyArray<string>,
  mode: "auto" | "outline"
): { block: string; modeUsed: "none" | "full" | "relevant" | "outline" } {
  const parts: string[] = [];
  let modeUsed: "none" | "full" | "relevant" | "outline" = "none";

  const addDoc = (
    label: string,
    content: string | undefined,
    kind: "full" | "relevant" | "outline"
  ): void => {
    if (!content?.trim()) {
      return;
    }
    const body =
      kind === "outline"
        ? extractMarkdownOutline(content)
        : kind === "relevant"
          ? extractRelevantPrdSections(content, prdRefs)
          : content.trim();
    if (!body.trim()) {
      return;
    }
    parts.push(`<dokumen nama="${label}" mode="${kind}">\n${body}\n</dokumen>`);
    if (kind === "outline") {
      modeUsed = "outline";
    } else if (kind === "relevant" && modeUsed !== "outline") {
      modeUsed = "relevant";
    } else if (modeUsed === "none") {
      modeUsed = "full";
    }
  };

  if (stage === "plan") {
    addDoc("PRD.md", docsMap.get("prd"), mode === "outline" ? "outline" : "full");
  } else if (stage === "design") {
    addDoc("PRD.md", docsMap.get("prd"), "outline");
    addDoc("PLAN.md", docsMap.get("plan"), "outline");
  } else if (stage === "prompts") {
    addDoc(
      "PRD.md",
      docsMap.get("prd"),
      mode === "outline" ? "outline" : "relevant"
    );
    addDoc("PLAN.md", docsMap.get("plan"), mode === "outline" ? "outline" : "full");
    addDoc("DESIGN.md", docsMap.get("design"), "outline");
  }

  return {
    block: parts.join("\n\n"),
    modeUsed,
  };
}

function buildFallbackAttachmentSummary(att: AttachmentRow): string {
  if (att.kind === "image" || att.kind === "frame") {
    const label = att.frame_label ? ` (${att.frame_label})` : "";
    return `Lampiran gambar ${att.filename}${label}.`;
  }
  const text = (att.extracted_text ?? "").replace(/\s+/g, " ").trim();
  if (!text) {
    return `Lampiran dokumen ${att.filename} (tanpa teks terekstrak).`;
  }
  const excerpt = Array.from(text).slice(0, 240).join("").trim();
  return `Ringkasan awal ${att.filename}: ${excerpt}${text.length > 240 ? "..." : ""}`;
}

function formatAttachmentForMessage(input: {
  attachment: AttachmentRow;
  stage: ProjectStage;
  isOriginMessage: boolean;
  summaryText: string | null;
}): string {
  const { attachment, stage, isOriginMessage, summaryText } = input;
  const safeName = sanitizeAttribute(attachment.filename);

  if (attachment.kind === "image" || attachment.kind === "frame") {
    const labelAttr = attachment.frame_label
      ? ` label="${sanitizeAttribute(attachment.frame_label)}"`
      : "";
    if (shouldSendRawAttachment({ stage, isOriginMessage })) {
      return `<lampiran nama="${safeName}" jenis="${attachment.kind}"${labelAttr}>[gambar terlampir]</lampiran>`;
    }
    const text = summaryText?.trim() || buildFallbackAttachmentSummary(attachment);
    return `<lampiran nama="${safeName}" ringkasan="true">\n${text}\n</lampiran>`;
  }

  if (
    shouldSendRawAttachment({ stage, isOriginMessage }) &&
    attachment.extracted_text
  ) {
    const suffix = attachment.truncated === 1 ? ' dipotong="true"' : "";
    const safeText = attachment.extracted_text.replace(
      /<\/lampiran/gi,
      "<\\/lampiran"
    );
    return `<lampiran nama="${safeName}"${suffix}>\n${safeText}\n</lampiran>`;
  }

  const resolvedSummary =
    summaryText?.trim() ||
    attachment.summary?.trim() ||
    buildFallbackAttachmentSummary(attachment);

  return `<lampiran nama="${safeName}" ringkasan="true">\n${resolvedSummary}\n</lampiran>`;
}

function formatMessageTextForTranscript(
  msg: ContextMessageItem,
  attachmentBlocks: ReadonlyArray<string>
): string {
  const roleLabel = msg.role === "user" ? "Pengguna" : "Asisten";
  const body =
    msg.contentMd.trim() ||
    (msg.kind === "card" && msg.cardType ? `[Kartu: ${msg.cardType}]` : "");
  const combined = [body, ...attachmentBlocks].filter(Boolean).join("\n");
  return `${roleLabel} (#${msg.seq}): ${combined}`;
}

function chunkTranscriptItems(
  items: ReadonlyArray<string>,
  maxChunkTokens: number = MAX_SUMMARY_CHUNK_TOKENS
): string[] {
  const chunks: string[] = [];
  let current: string[] = [];
  let currentTokens = 0;

  for (const rawItem of items) {
    const safeItem = truncateToTokenBudget(rawItem, maxChunkTokens);
    const itemTokens = estimateTextTokens(safeItem);

    if (current.length > 0 && currentTokens + itemTokens > maxChunkTokens) {
      chunks.push(current.join("\n"));
      current = [];
      currentTokens = 0;
    }

    current.push(safeItem);
    currentTokens += itemTokens;
  }

  if (current.length > 0) {
    chunks.push(current.join("\n"));
  }

  return chunks;
}

function composeSystemPrompt(parts: {
  roleInstruction: string;
  lockedDecisionsBlock: string;
  parentDocsBlock: string;
  conversationSummary: string | null;
}): string {
  const sections: string[] = [parts.roleInstruction];
  if (parts.lockedDecisionsBlock.trim()) {
    sections.push(parts.lockedDecisionsBlock.trim());
  }
  if (parts.parentDocsBlock.trim()) {
    sections.push(`<dokumen_induk>\n${parts.parentDocsBlock.trim()}\n</dokumen_induk>`);
  }
  if (parts.conversationSummary?.trim()) {
    sections.push(
      `<ringkasan_percakapan>\n${parts.conversationSummary.trim()}\n</ringkasan_percakapan>`
    );
  }
  return sections.join("\n\n");
}

function loadProjectMessagesWithAttachments(
  db: AppDatabase,
  projectId: string
): ContextMessageItem[] {
  const msgRows = db
    .select()
    .from(messages)
    .where(and(eq(messages.project_id, projectId), eq(messages.superseded, 0)))
    .orderBy(asc(messages.seq))
    .all();

  if (msgRows.length === 0) {
    return [];
  }

  const attRows = listProjectAttachments(db, projectId);
  const attByMsg = new Map<string, AttachmentRow[]>();
  for (const att of attRows) {
    if (!att.message_id) {
      continue;
    }
    const list = attByMsg.get(att.message_id) ?? [];
    list.push(att);
    attByMsg.set(att.message_id, list);
  }

  return msgRows.map((row) => ({
    id: row.id,
    seq: row.seq,
    role: row.role === "user" ? "user" : "assistant",
    kind: row.kind === "card" ? "card" : "text",
    cardType: row.card_type,
    contentMd: row.content_md,
    superseded: row.superseded === 1,
    interrupted: row.interrupted === 1,
    attachments: attByMsg.get(row.id) ?? [],
  }));
}

function loadLockedFeatures(
  db: AppDatabase,
  projectId: string
): ContextLockedFeature[] {
  return db
    .select({
      code: features.code,
      name: features.name,
      description: features.description,
      category: features.category,
      tier: features.tier,
      effort: features.effort,
    })
    .from(features)
    .where(
      and(
        eq(features.project_id, projectId),
        eq(features.locked, 1),
        eq(features.selected, 1)
      )
    )
    .orderBy(asc(features.position), asc(features.code))
    .all();
}

function loadProjectDocumentsMap(
  db: AppDatabase,
  projectId: string
): Map<string, string> {
  const rows = db
    .select({
      type: documents.type,
      contentMd: documents.content_md,
    })
    .from(documents)
    .where(eq(documents.project_id, projectId))
    .all();

  const map = new Map<string, string>();
  for (const row of rows) {
    map.set(row.type, row.contentMd);
  }
  return map;
}

/**
 * Menyusun konteks AI sesuai FR-35 dan FR-36:
 * - instruksi peran
 * - keputusan terkunci (ringkas, tidak pernah dipotong saat meringkas percakapan)
 * - dokumen induk relevan (turun ke outline bila melebihi anggaran)
 * - maksimal 10 pesan terakhir + ringkasan percakapan lama
 * - teks mentah lampiran hanya di pesan asalnya pada tahap Analisis & Fitur,
 *   selainnya diganti `attachments.summary` (dibuat sekali & disimpan)
 * - bila melebihi anggaran token dari Pengaturan, pesan tertua diringkas
 */
export async function buildRoleContext(
  options: BuildContextOptions
): Promise<BuiltRoleContext> {
  const projectRow = options.db
    .select({ id: projects.id, stage: projects.stage })
    .from(projects)
    .where(eq(projects.id, options.projectId))
    .get();

  const stage =
    options.stage ??
    normalizeProjectStage(projectRow?.stage ?? "analisis");
  const roleDef = getRoleDefinition(options.role);
  const roleInstruction = roleDef.buildSystemInstruction(
    options.extraSystemInstruction
  );

  const generalSettings = getGeneralSettings(options.db);
  const budget = Math.max(
    1,
    Math.floor(options.budgetOverride ?? generalSettings.contextBudget)
  );
  const recentLimit = Math.max(
    1,
    Math.floor(options.recentMessagesLimit ?? DEFAULT_RECENT_MESSAGES_LIMIT)
  );

  const decisionsMap = listProjectDecisions(options.db, options.projectId);
  const lockedFeatures = loadLockedFeatures(options.db, options.projectId);
  const lockedDecisionsBlock = formatLockedDecisions(
    decisionsMap,
    lockedFeatures
  );

  const docsMap = loadProjectDocumentsMap(options.db, options.projectId);
  const prdRefs = options.prdRefs ?? [];

  let parentDocsSelection = selectRelevantParentDocs(
    stage,
    docsMap,
    prdRefs,
    "auto"
  );

  const allMessages = loadProjectMessagesWithAttachments(
    options.db,
    options.projectId
  );

  const latestUserMsg = [...allMessages]
    .reverse()
    .find((msg) => msg.role === "user");
  const originMessageId =
    options.originMessageId !== undefined
      ? options.originMessageId
      : (latestUserMsg?.id ?? null);

  let attachmentSummariesCreated = 0;

  const ensureAttachmentSummary = async (
    att: AttachmentRow
  ): Promise<string> => {
    const existing = att.summary?.trim();
    if (existing) {
      return existing;
    }

    let createdSummary = "";
    if (options.summarizeAttachment) {
      createdSummary = (
        await options.summarizeAttachment({ attachment: att })
      ).trim();
    } else if (att.extracted_text?.trim()) {
      try {
        createdSummary = await summarizeAttachmentWithGateway({
          db: options.db,
          modelId: options.modelId,
          filename: att.filename,
          extractedText: att.extracted_text,
          abortSignal: options.abortSignal,
          timeoutMs: options.timeoutMs,
          headers: options.headers,
          fetch: options.fetch,
          configOverride: options.configOverride,
        });
      } catch (error) {
        logger.warn("Gagal meringkas lampiran via gateway; memakai ringkasan lokal", {
          attachmentId: att.id,
          projectId: options.projectId,
          error,
        });
      }
    }

    const finalSummary = createdSummary || buildFallbackAttachmentSummary(att);
    setAttachmentSummary(options.db, att.id, finalSummary);
    att.summary = finalSummary;
    attachmentSummariesCreated += 1;
    return finalSummary;
  };

  const renderMessageContent = async (
    msg: ContextMessageItem
  ): Promise<{ content: string; attachmentBlocks: string[] }> => {
    const isOriginMessage =
      originMessageId !== null && msg.id === originMessageId;
    const attachmentBlocks: string[] = [];

    for (const att of msg.attachments ?? []) {
      const useRaw = shouldSendRawAttachment({ stage, isOriginMessage });
      const summaryText = useRaw ? null : await ensureAttachmentSummary(att);
      attachmentBlocks.push(
        formatAttachmentForMessage({
          attachment: att,
          stage,
          isOriginMessage,
          summaryText,
        })
      );
    }

    const baseText =
      msg.contentMd.trim() ||
      (msg.kind === "card" && msg.cardType ? `[Kartu: ${msg.cardType}]` : "");
    const content = [baseText, ...attachmentBlocks].filter(Boolean).join("\n\n");
    return { content, attachmentBlocks };
  };

  const renderedMap = new Map<
    string,
    { content: string; attachmentBlocks: string[] }
  >();
  for (const msg of allMessages) {
    renderedMap.set(msg.id, await renderMessageContent(msg));
  }

  let conversationSummary = getStageConversationSummary(
    options.db,
    options.projectId,
    stage
  );
  let summaryUpdated = false;
  let summarizedMessageCount = 0;

  const splitIndex = Math.max(0, allMessages.length - recentLimit);
  const initialOlder = allMessages.slice(0, splitIndex);
  const recentMessages = allMessages.slice(splitIndex);

  const runSummarizer = async (
    previousSummary: string | null,
    transcriptChunk: string
  ): Promise<string> => {
    if (options.summarizeConversation) {
      return (
        await options.summarizeConversation({
          previousSummary,
          transcript: transcriptChunk,
        })
      ).trim();
    }
    return summarizeConversationWithGateway({
      db: options.db,
      modelId: options.modelId,
      previousSummary,
      transcript: transcriptChunk,
      abortSignal: options.abortSignal,
      timeoutMs: options.timeoutMs,
      headers: options.headers,
      fetch: options.fetch,
      configOverride: options.configOverride,
    });
  };

  const summarizeBatch = async (
    batch: ReadonlyArray<ContextMessageItem>
  ): Promise<void> => {
    if (batch.length === 0) {
      return;
    }
    const transcriptItems = batch.map((msg) => {
      const rendered = renderedMap.get(msg.id);
      return formatMessageTextForTranscript(
        msg,
        rendered?.attachmentBlocks ?? []
      );
    });
    const chunks = chunkTranscriptItems(transcriptItems);
    for (const chunk of chunks) {
      const next = await runSummarizer(conversationSummary, chunk);
      if (next.trim()) {
        conversationSummary = next.trim();
        summaryUpdated = true;
      }
    }
    summarizedMessageCount += batch.length;
  };

  // Ringkas pesan yang berada di luar jendela 10 pesan terakhir.
  if (initialOlder.length > 0) {
    await summarizeBatch(initialOlder);
  }

  const toModelMessages = (
    items: ReadonlyArray<ContextMessageItem>
  ): ModelMessage[] =>
    items.map((msg) => ({
      role: msg.role,
      content: renderedMap.get(msg.id)?.content ?? msg.contentMd,
    }));

  const buildSnapshot = () => {
    const modelMessages = toModelMessages(recentMessages);
    const system = composeSystemPrompt({
      roleInstruction,
      lockedDecisionsBlock,
      parentDocsBlock: parentDocsSelection.block,
      conversationSummary,
    });
    const estimatedTokens = estimateMessagesTokens(system, modelMessages);
    return { system, modelMessages, estimatedTokens };
  };

  let snapshot = buildSnapshot();

  // Bila dokumen induk sendiri membuat konteks melebihi anggaran, turunkan ke outline.
  if (
    snapshot.estimatedTokens > budget &&
    parentDocsSelection.modeUsed !== "none" &&
    parentDocsSelection.modeUsed !== "outline"
  ) {
    parentDocsSelection = selectRelevantParentDocs(
      stage,
      docsMap,
      prdRefs,
      "outline"
    );
    snapshot = buildSnapshot();
  }

  // Bila masih melebihi anggaran, ringkas pesan tertua dari jendela pesan terakhir.
  while (snapshot.estimatedTokens > budget && recentMessages.length > 1) {
    const oldest = recentMessages.shift();
    if (!oldest) {
      break;
    }
    await summarizeBatch([oldest]);
    snapshot = buildSnapshot();
  }

  // Bila masih melebihi anggaran setelah hanya tersisa maksimal 1 pesan,
  // padatkan ringkasan percakapan (tanpa menyentuh blok keputusan terkunci).
  if (snapshot.estimatedTokens > budget && conversationSummary) {
    const systemWithoutSummary = composeSystemPrompt({
      roleInstruction,
      lockedDecisionsBlock,
      parentDocsBlock: parentDocsSelection.block,
      conversationSummary: null,
    });
    const overhead =
      estimateMessagesTokens(systemWithoutSummary, snapshot.modelMessages) + 12;
    const summaryBudget = Math.max(0, budget - overhead);
    if (summaryBudget <= 0) {
      conversationSummary = null;
    } else {
      conversationSummary = truncateToTokenBudget(
        conversationSummary,
        summaryBudget
      );
    }
    summaryUpdated = true;
    snapshot = buildSnapshot();
  }

  // Bila satu pesan terakhir pun terlalu besar, potong pesan tersebut secara aman.
  if (snapshot.estimatedTokens > budget && recentMessages.length === 1) {
    const onlyMsg = recentMessages[0];
    if (onlyMsg) {
      const baseSystem = composeSystemPrompt({
        roleInstruction,
        lockedDecisionsBlock,
        parentDocsBlock: parentDocsSelection.block,
        conversationSummary,
      });
      const baseTokens = estimateMessagesTokens(baseSystem, []) + 4;
      const msgBudget = Math.max(0, budget - baseTokens);
      const rendered = renderedMap.get(onlyMsg.id);
      if (rendered && msgBudget > 0) {
        rendered.content = truncateToTokenBudget(rendered.content, msgBudget);
      } else if (rendered) {
        rendered.content = truncateToTokenBudget(rendered.content, 16);
      }
      snapshot = buildSnapshot();
    }
  }

  // Bila dokumen induk mode outline masih meluap, potong hanya dokumen induk (keputusan tetap utuh).
  if (
    snapshot.estimatedTokens > budget &&
    parentDocsSelection.block.trim().length > 0
  ) {
    const withoutDocs = composeSystemPrompt({
      roleInstruction,
      lockedDecisionsBlock,
      parentDocsBlock: "",
      conversationSummary,
    });
    const docsOverhead =
      estimateMessagesTokens(withoutDocs, snapshot.modelMessages) + 16;
    const docsBudget = Math.max(0, budget - docsOverhead);
    parentDocsSelection = {
      block: truncateToTokenBudget(parentDocsSelection.block, docsBudget),
      modeUsed: docsBudget > 0 ? "outline" : "none",
    };
    snapshot = buildSnapshot();
  }

  const persistSummary = options.persistSummary !== false;
  if (persistSummary && summaryUpdated && conversationSummary) {
    saveStageConversationSummary(
      options.db,
      options.projectId,
      stage,
      conversationSummary,
      options.now
    );
  }

  const lockedDecisionsIntact =
    lockedDecisionsBlock.length === 0 ||
    snapshot.system.includes(lockedDecisionsBlock);

  return {
    role: options.role,
    stage,
    system: snapshot.system,
    messages: snapshot.modelMessages,
    lockedDecisionsBlock,
    lockedDecisionsIntact,
    parentDocsMode: parentDocsSelection.modeUsed,
    summary: conversationSummary,
    summaryUpdated,
    summarizedMessageCount,
    keptMessageCount: recentMessages.length,
    attachmentSummariesCreated,
    estimatedTokens: snapshot.estimatedTokens,
    budget,
  };
}
