import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import type {
  ChatMessageAttachment,
  ChatMessageRecord,
  MessageCardType,
  MessageKind,
  MessageRole,
  ProjectTokenStats,
} from "@/types/project";
import { calculateTokenCost } from "@/lib/format";
import type { AppDatabase } from "./client";
import { aiRuns, attachments, messages, modelsCache, projects } from "./schema";

const MESSAGE_CARD_TYPES = new Set<string>([
  "fitur",
  "fitur_final",
  "stack_wizard",
  "stack_confirm",
  "style_options",
  "style_spec",
  "cta_prd",
  "cta_plan",
  "cta_design",
  "cta_prompts",
  "error",
]);

function normalizeRole(value: string): MessageRole {
  return value === "user" ? "user" : "assistant";
}

function normalizeKind(value: string): MessageKind {
  return value === "card" ? "card" : "text";
}

function normalizeCardType(value: string | null): MessageCardType | null {
  if (!value) {
    return null;
  }
  return MESSAGE_CARD_TYPES.has(value) ? (value as MessageCardType) : null;
}

function toAttachmentMeta(
  row: typeof attachments.$inferSelect
): ChatMessageAttachment {
  const kind =
    row.kind === "image" || row.kind === "frame" ? row.kind : "document";
  return {
    id: row.id,
    kind,
    filename: row.filename,
    mime: row.mime,
    size_bytes: row.size_bytes,
    truncated: row.truncated === 1,
    frame_group: row.frame_group,
    frame_label: row.frame_label,
    token_estimate: row.token_estimate,
    thumb_url:
      kind === "image" || kind === "frame"
        ? `/api/attachments/${encodeURIComponent(row.id)}?thumb=1`
        : null,
  };
}

export function toMessageRecord(
  row: typeof messages.$inferSelect,
  messageAttachments?: ChatMessageAttachment[]
): ChatMessageRecord {
  const record: ChatMessageRecord = {
    id: row.id,
    project_id: row.project_id,
    role: normalizeRole(row.role),
    kind: normalizeKind(row.kind),
    card_type: normalizeCardType(row.card_type),
    content_md: row.content_md,
    payload_json: row.payload_json,
    state_json: row.state_json,
    superseded: row.superseded,
    interrupted: row.interrupted,
    context_prompt_id: row.context_prompt_id,
    model_id: row.model_id,
    seq: row.seq,
    created_at: row.created_at,
  };
  if (messageAttachments && messageAttachments.length > 0) {
    record.attachments = messageAttachments;
  }
  return record;
}

export function listProjectMessages(
  db: AppDatabase,
  projectId: string
): ChatMessageRecord[] {
  const rows = db
    .select()
    .from(messages)
    .where(eq(messages.project_id, projectId))
    .orderBy(asc(messages.seq))
    .all();

  if (rows.length === 0) {
    return [];
  }

  const attachmentRows = db
    .select()
    .from(attachments)
    .where(eq(attachments.project_id, projectId))
    .orderBy(asc(attachments.created_at))
    .all();

  const attachmentsByMessage = new Map<string, ChatMessageAttachment[]>();
  for (const att of attachmentRows) {
    if (!att.message_id) {
      continue;
    }
    const list = attachmentsByMessage.get(att.message_id) ?? [];
    list.push(toAttachmentMeta(att));
    attachmentsByMessage.set(att.message_id, list);
  }

  return rows.map((row) =>
    toMessageRecord(row, attachmentsByMessage.get(row.id))
  );
}

export function getLatestActiveMessage(
  db: AppDatabase,
  projectId: string
): ChatMessageRecord | null {
  const row = db
    .select()
    .from(messages)
    .where(and(eq(messages.project_id, projectId), eq(messages.superseded, 0)))
    .orderBy(desc(messages.seq))
    .limit(1)
    .get();
  return row ? toMessageRecord(row) : null;
}

export function getLatestUserMessage(
  db: AppDatabase,
  projectId: string
): ChatMessageRecord | null {
  const row = db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.project_id, projectId),
        eq(messages.role, "user"),
        eq(messages.superseded, 0)
      )
    )
    .orderBy(desc(messages.seq))
    .limit(1)
    .get();
  return row ? toMessageRecord(row) : null;
}

export function getFirstUserMessage(
  db: AppDatabase,
  projectId: string
): ChatMessageRecord | null {
  const row = db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.project_id, projectId),
        eq(messages.role, "user"),
        eq(messages.superseded, 0)
      )
    )
    .orderBy(asc(messages.seq))
    .limit(1)
    .get();
  return row ? toMessageRecord(row) : null;
}

export function hasPriorAssistantTextMessage(
  db: AppDatabase,
  projectId: string,
  beforeSeq: number
): boolean {
  const row = db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.project_id, projectId),
        eq(messages.role, "assistant"),
        eq(messages.kind, "text"),
        eq(messages.superseded, 0),
        lt(messages.seq, beforeSeq)
      )
    )
    .limit(1)
    .get();
  return Boolean(row);
}

export function getLatestAssistantTextMessageBefore(
  db: AppDatabase,
  projectId: string,
  beforeSeq: number
): ChatMessageRecord | null {
  const row = db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.project_id, projectId),
        eq(messages.role, "assistant"),
        eq(messages.kind, "text"),
        eq(messages.superseded, 0),
        lt(messages.seq, beforeSeq)
      )
    )
    .orderBy(desc(messages.seq))
    .limit(1)
    .get();
  return row ? toMessageRecord(row) : null;
}

export function getMessageAttachments(
  db: AppDatabase,
  messageId: string
): Array<typeof attachments.$inferSelect> {
  return db
    .select()
    .from(attachments)
    .where(eq(attachments.message_id, messageId))
    .orderBy(asc(attachments.created_at))
    .all();
}

export function countProjectUserMessages(
  db: AppDatabase,
  projectId: string
): number {
  const row = db
    .select({ count: sql<number>`count(*)` })
    .from(messages)
    .where(and(eq(messages.project_id, projectId), eq(messages.role, "user")))
    .get();
  return Number(row?.count ?? 0);
}

export interface InsertMessageInput {
  projectId: string;
  role: MessageRole;
  kind: MessageKind;
  cardType?: MessageCardType | null;
  contentMd: string;
  payloadJson?: string | null;
  stateJson?: string | null;
  interrupted?: boolean;
  contextPromptId?: string | null;
  modelId?: string | null;
  attachmentUpdates?: Array<{ id: string; path: string }>;
  touchProjectModelId?: boolean;
  now?: Date;
}

export function insertMessageSequential(
  db: AppDatabase,
  input: InsertMessageInput
): ChatMessageRecord {
  const id = crypto.randomUUID();
  const nowIso = (input.now ?? new Date()).toISOString();

  const inserted = db.transaction(
    (tx) => {
      const seqRow = tx
        .select({
          maxSeq: sql<number>`coalesce(max(${messages.seq}), 0)`,
        })
        .from(messages)
        .where(eq(messages.project_id, input.projectId))
        .get();
      const nextSeq = Number(seqRow?.maxSeq ?? 0) + 1;

      const row = tx
        .insert(messages)
        .values({
          id,
          project_id: input.projectId,
          role: input.role,
          kind: input.kind,
          card_type: input.cardType ?? null,
          content_md: input.contentMd,
          payload_json: input.payloadJson ?? null,
          state_json: input.stateJson ?? null,
          superseded: 0,
          interrupted: input.interrupted ? 1 : 0,
          context_prompt_id: input.contextPromptId ?? null,
          model_id: input.modelId ?? null,
          seq: nextSeq,
          created_at: nowIso,
        })
        .returning()
        .get();

      if (input.attachmentUpdates && input.attachmentUpdates.length > 0) {
        for (const item of input.attachmentUpdates) {
          tx.update(attachments)
            .set({
              project_id: input.projectId,
              message_id: id,
              path: item.path,
            })
            .where(eq(attachments.id, item.id))
            .run();
        }
      }

      const projectUpdate: { updated_at: string; model_id?: string | null } = {
        updated_at: nowIso,
      };
      if (input.touchProjectModelId && input.modelId !== undefined) {
        projectUpdate.model_id = input.modelId;
      }

      tx.update(projects)
        .set(projectUpdate)
        .where(eq(projects.id, input.projectId))
        .run();

      return row;
    },
    { behavior: "immediate" }
  );

  return toMessageRecord(inserted);
}

export function markMessagesSuperseded(
  db: AppDatabase,
  projectId: string,
  messageIds: ReadonlyArray<string>
): void {
  if (messageIds.length === 0) {
    return;
  }
  db.update(messages)
    .set({ superseded: 1 })
    .where(
      and(
        eq(messages.project_id, projectId),
        inArray(messages.id, [...messageIds])
      )
    )
    .run();
}

export function getMessageById(
  db: AppDatabase,
  projectId: string,
  messageId: string
): ChatMessageRecord | null {
  const row = db
    .select()
    .from(messages)
    .where(and(eq(messages.project_id, projectId), eq(messages.id, messageId)))
    .get();
  return row ? toMessageRecord(row) : null;
}

export function getActiveCardMessage(
  db: AppDatabase,
  projectId: string,
  cardType: MessageCardType
): ChatMessageRecord | null {
  const row = db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.project_id, projectId),
        eq(messages.kind, "card"),
        eq(messages.card_type, cardType),
        eq(messages.superseded, 0)
      )
    )
    .orderBy(desc(messages.seq))
    .limit(1)
    .get();
  return row ? toMessageRecord(row) : null;
}

export function markCardsSupersededByType(
  db: AppDatabase,
  projectId: string,
  cardType: MessageCardType
): string[] {
  const updated = db
    .update(messages)
    .set({ superseded: 1 })
    .where(
      and(
        eq(messages.project_id, projectId),
        eq(messages.kind, "card"),
        eq(messages.card_type, cardType),
        eq(messages.superseded, 0)
      )
    )
    .returning({ id: messages.id })
    .all();
  return updated.map((row) => row.id);
}

export function updateMessageStateJson(
  db: AppDatabase,
  projectId: string,
  messageId: string,
  stateJson: string,
  now: Date = new Date()
): boolean {
  const nowIso = now.toISOString();
  return db.transaction(
    (tx) => {
      const res = tx
        .update(messages)
        .set({ state_json: stateJson })
        .where(
          and(
            eq(messages.project_id, projectId),
            eq(messages.id, messageId),
            eq(messages.kind, "card")
          )
        )
        .run();
      if (res.changes === 0) {
        return false;
      }
      tx.update(projects)
        .set({ updated_at: nowIso })
        .where(eq(projects.id, projectId))
        .run();
      return true;
    },
    { behavior: "immediate" }
  );
}

export function getProjectTokenStats(
  db: AppDatabase,
  projectId: string
): ProjectTokenStats {
  const rows = db
    .select({
      modelId: aiRuns.model_id,
      tokensIn: sql<number>`coalesce(sum(${aiRuns.tokens_in}), 0)`,
      tokensOut: sql<number>`coalesce(sum(${aiRuns.tokens_out}), 0)`,
      estimatedCount: sql<number>`coalesce(sum(${aiRuns.usage_estimated}), 0)`,
      costSum: sql<number | null>`sum(${aiRuns.cost_estimate})`,
      priceIn: modelsCache.price_in,
      priceOut: modelsCache.price_out,
    })
    .from(aiRuns)
    .leftJoin(modelsCache, eq(aiRuns.model_id, modelsCache.id))
    .where(eq(aiRuns.project_id, projectId))
    .groupBy(aiRuns.model_id)
    .all();

  let tokensIn = 0;
  let tokensOut = 0;
  let estimatedCount = 0;
  let totalCost = 0;
  let hasAnyCost = false;

  for (const row of rows) {
    const runIn = Number(row.tokensIn ?? 0);
    const runOut = Number(row.tokensOut ?? 0);
    tokensIn += runIn;
    tokensOut += runOut;
    estimatedCount += Number(row.estimatedCount ?? 0);

    const liveCost = calculateTokenCost(
      runIn,
      runOut,
      row.priceIn ?? null,
      row.priceOut ?? null
    );
    if (liveCost !== null) {
      totalCost += liveCost;
      hasAnyCost = true;
    } else if (typeof row.costSum === "number" && Number.isFinite(row.costSum)) {
      totalCost += row.costSum;
      hasAnyCost = true;
    }
  }

  return {
    totalTokens: tokensIn + tokensOut,
    tokensIn,
    tokensOut,
    estimated: estimatedCount > 0,
    costEstimate: hasAnyCost ? totalCost : null,
  };
}
