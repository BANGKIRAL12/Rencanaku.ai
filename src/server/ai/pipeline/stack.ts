import { and, eq } from "drizzle-orm";
import { logger } from "@/lib/logger";
import type { AppDatabase } from "@/server/db/client";
import {
  getProjectDecision,
  upsertProjectDecision,
} from "@/server/db/decisions";
import { listProjectFeatures } from "@/server/db/features";
import {
  getMessageById,
  insertMessageSequential,
  markCardsSupersededByType,
} from "@/server/db/messages";
import { messages, projects } from "@/server/db/schema";
import type { StackAnswerInput } from "@/types/actions";
import type { FeatureFinalDecision } from "@/types/features";
import { normalizeProjectStage } from "@/types/project";
import {
  areAllStackQuestionsAnswered,
  buildDefaultStackWizardState,
  isStackQuestionAnswered,
  parseStackWizardPayload,
  parseStackWizardState,
  resolveStackAnswerLabel,
  sanitizeStackWizardAnswers,
  STACK_ANSWERS_DECISION_KEY,
  STACK_CUSTOM_MAX_LENGTH,
  STACK_CUSTOM_OPTION_VALUE,
  STACK_MAX_OPTIONS,
  STACK_MAX_QUESTIONS,
  type StackAnswerSummaryItem,
  type StackAnswersDecision,
  type StackQuestionItem,
  type StackQuestionOption,
  type StackWizardPayload,
  type StackWizardState,
} from "@/types/stack";
import { buildRoleContext } from "../context";
import { generateStructuredFromGateway } from "../gateway";
import type { RunUsageTotals } from "../runs";
import {
  AiGatewayError,
  isAbortLikeError,
  RunAbortedError,
  stackQuestionsSchema,
  type StackQuestions,
} from "../schemas";
import { FEATURES_FINAL_DECISION_KEY } from "./fitur-final";
import { assertValidTransition } from "./state-machine";

export const STACK_WIZARD_SYSTEM_MARKER = "[STACK_WIZARD]";

export interface GenerateStackQuestionsOptions {
  db: AppDatabase;
  projectId: string;
  modelId: string;
  instruction?: string | null;
  originMessageId?: string | null;
  abortSignal?: AbortSignal;
  onProgress?: (progress: { step: number; total: number; label: string }) => void;
  now?: Date;
}

export interface GenerateStackQuestionsResult {
  messageId: string;
  supersededCardIds: string[];
  payload: StackWizardPayload;
  state: StackWizardState;
  usage: RunUsageTotals;
}

function normalizeStackQuestionsOutput(
  raw: StackQuestions,
  instruction?: string | null
): StackWizardPayload {
  const seenIds = new Set<string>();
  const questions: StackQuestionItem[] = [];

  for (let i = 0; i < raw.questions.length; i += 1) {
    const q = raw.questions[i];
    if (!q) {
      continue;
    }

    let id = q.id.trim() || `q${i + 1}`;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${q.id.trim() || `q${i + 1}`}_${suffix}`;
      suffix += 1;
    }

    const seenValues = new Set<string>();
    const options: StackQuestionOption[] = [];
    for (const opt of q.options) {
      const value = opt.value.trim();
      const label = opt.label.trim();
      if (
        !value ||
        !label ||
        value === STACK_CUSTOM_OPTION_VALUE ||
        seenValues.has(value)
      ) {
        continue;
      }
      seenValues.add(value);
      options.push({
        value,
        label,
        ...(opt.description?.trim()
          ? { description: opt.description.trim() }
          : {}),
        ...(opt.recommended === true ? { recommended: true } : {}),
      });
    }

    if (options.length < 2) {
      continue;
    }

    seenIds.add(id);
    questions.push({
      id,
      title: q.title.trim(),
      ...(q.help?.trim() ? { help: q.help.trim() } : {}),
      options: options.slice(0, STACK_MAX_OPTIONS),
      allowCustom: true,
    });
  }

  return {
    questions: questions.slice(0, STACK_MAX_QUESTIONS),
    instruction: instruction?.trim() || null,
  };
}

function buildStackWizardUserPrompt(input: {
  description: string | null;
  finalFeaturesSummary: string;
  instruction?: string | null;
}): string {
  const sections: string[] = [];

  if (input.description && input.description.trim()) {
    sections.push(`Deskripsi proyek awal:\n${input.description.trim()}`);
  }

  sections.push(`Fitur final yang sudah dikunci:\n${input.finalFeaturesSummary}`);

  if (input.instruction && input.instruction.trim()) {
    sections.push(`Arahan atau keputusan tambahan pengguna:\n${input.instruction.trim()}`);
  }

  sections.push(
    [
      "Buat 4-8 pertanyaan wizard stack yang paling relevan dengan fitur final di atas.",
      "Contoh topik: stack utama, frontend/UI, database, autentikasi, hosting dan anggaran, bahasa pemrograman, agent coding.",
      "WAJIB lewati topik yang sudah diputuskan secara eksplisit oleh pengguna pada deskripsi atau arahan tambahan.",
      "Setiap pertanyaan memiliki 2-5 opsi konkret (value, label, description singkat, recommended: true pada opsi paling cocok) dan allowCustom: true.",
      "Gunakan bahasa yang sama dengan deskripsi pengguna (default Bahasa Indonesia).",
    ].join("\n")
  );

  return sections.join("\n\n");
}

function buildFinalFeaturesSummaryForStack(
  db: AppDatabase,
  projectId: string
): string {
  const decision = getProjectDecision<FeatureFinalDecision>(
    db,
    projectId,
    FEATURES_FINAL_DECISION_KEY
  );
  if (decision && Array.isArray(decision.features) && decision.features.length > 0) {
    return decision.features
      .slice(0, 80)
      .map(
        (feat) =>
          `- ${feat.code} [${feat.category}/${feat.tier}] ${feat.name}: ${feat.description}`
      )
      .join("\n");
  }

  const selectedFeatures = listProjectFeatures(db, projectId).filter(
    (feat) => feat.selected === 1
  );
  if (selectedFeatures.length === 0) {
    return "(belum ada daftar fitur terkunci)";
  }
  return selectedFeatures
    .slice(0, 80)
    .map(
      (feat) =>
        `- ${feat.code} [${feat.category}/${feat.tier}] ${feat.name}: ${feat.description}`
    )
    .join("\n");
}

function readProjectDescriptionText(
  db: AppDatabase,
  projectId: string
): string | null {
  const raw = getProjectDecision<unknown>(db, projectId, "description");
  if (typeof raw === "string") {
    return raw.trim() || null;
  }
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.idea === "string" && rec.idea.trim()) {
      return rec.idea.trim();
    }
    if (typeof rec.text === "string" && rec.text.trim()) {
      return rec.text.trim();
    }
  }
  return null;
}

function buildStackWizardSummaryMd(payload: StackWizardPayload): string {
  return `Jawab **${payload.questions.length} pertanyaan stack** di bawah ini satu per satu agar usulan arsitektur dan paket sesuai kebutuhan proyekmu.`;
}

/**
 * Menjalankan peran Arsitek untuk membuat 4-8 pertanyaan wizard stack
 * yang relevan dengan fitur final, melewati hal yang sudah diputuskan pengguna (PRD FR-22).
 */
export async function generateStackQuestionsPipeline(
  options: GenerateStackQuestionsOptions
): Promise<GenerateStackQuestionsResult> {
  const { db, projectId, modelId } = options;
  const now = options.now ?? new Date();

  if (options.abortSignal?.aborted) {
    throw new RunAbortedError("Pembuatan pertanyaan stack dibatalkan.");
  }

  options.onProgress?.({
    step: 1,
    total: 1,
    label: "Menyusun pertanyaan wizard stack",
  });

  const description = readProjectDescriptionText(db, projectId);
  const finalFeaturesSummary = buildFinalFeaturesSummaryForStack(db, projectId);

  const builtContext = await buildRoleContext({
    db,
    projectId,
    role: "arsitek",
    modelId,
    stage: "stack",
    originMessageId: options.originMessageId ?? null,
    extraSystemInstruction: `${STACK_WIZARD_SYSTEM_MARKER} Ajukan 4-8 pertanyaan pemilihan stack yang relevan dengan fitur final proyek. Lewati topik yang sudah diputuskan pengguna. Tiap pertanyaan wajib memiliki 2-5 pilihan (value, label, description, recommended) dan allowCustom: true.`,
    abortSignal: options.abortSignal,
  });

  const userPrompt = buildStackWizardUserPrompt({
    description,
    finalFeaturesSummary,
    instruction: options.instruction,
  });

  try {
    const aiResult = await generateStructuredFromGateway({
      db,
      modelId,
      system: builtContext.system,
      messages: [{ role: "user", content: userPrompt }],
      schema: stackQuestionsSchema,
      temperature: 0.2,
      abortSignal: options.abortSignal,
    });

    const payload = normalizeStackQuestionsOutput(
      aiResult.data,
      options.instruction
    );

    if (payload.questions.length < 4) {
      throw new AiGatewayError(
        "OUTPUT_INCOMPLETE",
        "Jumlah pertanyaan stack valid kurang dari 4.",
        502
      );
    }

    const state = buildDefaultStackWizardState();
    const supersededCardIds = markCardsSupersededByType(
      db,
      projectId,
      "stack_wizard"
    );

    const cardMessage = insertMessageSequential(db, {
      projectId,
      role: "assistant",
      kind: "card",
      cardType: "stack_wizard",
      contentMd: buildStackWizardSummaryMd(payload),
      payloadJson: JSON.stringify(payload),
      stateJson: JSON.stringify(state),
      modelId,
      now,
    });

    return {
      messageId: cardMessage.id,
      supersededCardIds,
      payload,
      state,
      usage: aiResult.usage,
    };
  } catch (error) {
    if (isAbortLikeError(error)) {
      throw new RunAbortedError("Pembuatan pertanyaan stack dibatalkan.");
    }
    logger.warn("Pipeline pembuatan pertanyaan stack gagal", {
      projectId,
      error,
    });
    throw error;
  }
}

export interface SubmitStackAnswersResult {
  messageId: string;
  confirmationText: string;
  decision: StackAnswersDecision;
  stage: "verifikasi";
}

/**
 * Memvalidasi seluruh jawaban wizard stack, menyimpannya ke `decisions.stack_answers`,
 * menandai kartu menjadi hanya baca (`submitted: true`), dan memindahkan tahap ke `verifikasi`.
 */
export function submitStackAnswers(
  db: AppDatabase,
  projectId: string,
  input: {
    messageId: string;
    answers: Record<string, StackAnswerInput>;
    modelId?: string | null;
    now?: Date;
  }
): SubmitStackAnswersResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const cardMessage = getMessageById(db, projectId, input.messageId);
  if (
    !cardMessage ||
    cardMessage.kind !== "card" ||
    cardMessage.card_type !== "stack_wizard"
  ) {
    throw new AiGatewayError(
      "NOT_FOUND",
      "Kartu wizard pertanyaan stack tidak ditemukan.",
      404
    );
  }

  if (cardMessage.superseded === 1) {
    throw new AiGatewayError(
      "CONFLICT",
      "Kartu wizard stack ini sudah digantikan dan bersifat hanya baca.",
      409
    );
  }

  const payload = parseStackWizardPayload(cardMessage.payload_json);
  if (!payload || payload.questions.length === 0) {
    throw new AiGatewayError(
      "CONFLICT",
      "Isi pertanyaan wizard stack tidak valid.",
      409
    );
  }

  const existingState = parseStackWizardState(cardMessage.state_json, payload);
  if (existingState.submitted) {
    throw new AiGatewayError(
      "CONFLICT",
      "Jawaban wizard stack dari kartu ini sudah dikirim sebelumnya.",
      409
    );
  }

  const sanitizedAnswers = sanitizeStackWizardAnswers(payload, input.answers);
  const unanswered = payload.questions.filter(
    (q) => !isStackQuestionAnswered(q, sanitizedAnswers[q.id])
  );
  if (unanswered.length > 0 || !areAllStackQuestionsAnswered(payload.questions, sanitizedAnswers)) {
    const firstMissing = unanswered[0];
    throw new AiGatewayError(
      "VALIDATION",
      firstMissing
        ? `Pertanyaan "${firstMissing.title}" belum dijawab dengan lengkap.`
        : "Semua pertanyaan stack wajib dijawab sebelum dikirim.",
      422
    );
  }

  assertValidTransition("stack", "verifikasi", true);

  const items: StackAnswerSummaryItem[] = payload.questions.map((question) => {
    const ans = sanitizedAnswers[question.id]!;
    const trimmedCustom =
      ans.value === STACK_CUSTOM_OPTION_VALUE && typeof ans.custom === "string"
        ? ans.custom.trim().slice(0, STACK_CUSTOM_MAX_LENGTH)
        : undefined;
    const answerLabel = resolveStackAnswerLabel(question, {
      value: ans.value,
      ...(trimmedCustom ? { custom: trimmedCustom } : {}),
    });
    return {
      id: question.id,
      title: question.title,
      answerValue: ans.value,
      answerLabel,
      ...(trimmedCustom ? { custom: trimmedCustom } : {}),
    };
  });

  const decision = db.transaction(
    (tx) => {
      const txDb = tx as unknown as AppDatabase;
      const projectRow = tx
        .select({ id: projects.id, stage: projects.stage })
        .from(projects)
        .where(eq(projects.id, projectId))
        .get();

      if (!projectRow) {
        throw new AiGatewayError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
      }

      const currentStage = normalizeProjectStage(projectRow.stage);
      if (currentStage !== "stack") {
        throw new AiGatewayError(
          "CONFLICT",
          `Tahap proyek sudah berubah menjadi "${currentStage}".`,
          409
        );
      }

      const nextDecision: StackAnswersDecision = {
        sourceMessageId: cardMessage.id,
        answers: sanitizedAnswers,
        items,
        submittedAt: nowIso,
      };

      upsertProjectDecision(
        txDb,
        projectId,
        STACK_ANSWERS_DECISION_KEY,
        nextDecision,
        now
      );

      const finalState: StackWizardState = {
        currentIndex: Math.max(0, payload.questions.length - 1),
        answers: sanitizedAnswers,
        submitted: true,
        submittedAt: nowIso,
      };

      const updatedCard = tx
        .update(messages)
        .set({ state_json: JSON.stringify(finalState) })
        .where(
          and(
            eq(messages.project_id, projectId),
            eq(messages.id, cardMessage.id),
            eq(messages.kind, "card")
          )
        )
        .run();

      if (updatedCard.changes === 0) {
        throw new AiGatewayError(
          "NOT_FOUND",
          "Kartu wizard pertanyaan stack tidak ditemukan.",
          404
        );
      }

      const updatedProject = tx
        .update(projects)
        .set({ stage: "verifikasi", updated_at: nowIso })
        .where(and(eq(projects.id, projectId), eq(projects.stage, "stack")))
        .run();

      if (updatedProject.changes === 0) {
        throw new AiGatewayError(
          "CONFLICT",
          "Gagal memindahkan tahap proyek ke Verifikasi.",
          409
        );
      }

      return nextDecision;
    },
    { behavior: "immediate" }
  );

  const summaryLines = decision.items.map(
    (item) => `- **${item.title}**: ${item.answerLabel}`
  );
  const confirmationText = [
    `Jawaban wizard stack tersimpan (${decision.items.length} pertanyaan). Tahap proyek berpindah ke **Verifikasi**.`,
    "",
    ...summaryLines,
  ].join("\n");

  const confirmMessage = insertMessageSequential(db, {
    projectId,
    role: "assistant",
    kind: "text",
    contentMd: confirmationText,
    modelId: input.modelId ?? null,
    now,
  });

  return {
    messageId: confirmMessage.id,
    confirmationText,
    decision,
    stage: "verifikasi",
  };
}
