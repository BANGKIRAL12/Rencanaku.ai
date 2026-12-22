import { and, eq } from "drizzle-orm";
import { logger } from "@/lib/logger";
import type { AppDatabase } from "@/server/db/client";
import {
  deleteProjectDecision,
  getProjectDecision,
  upsertProjectDecision,
} from "@/server/db/decisions";
import {
  applyFeatureRevisions,
  listProjectFeatures,
  lockProjectFeatures,
  normalizeFeatureName,
  type AppendUserFeatureInput,
  type FeatureDetailUpdateInput,
} from "@/server/db/features";
import {
  getActiveCardMessage,
  insertMessageSequential,
  markCardsSupersededByType,
} from "@/server/db/messages";
import { messages, projects } from "@/server/db/schema";
import {
  findUnknownFeatureCodes,
  normalizeFeatureCodeRef,
  parseFeatureFinalPayload,
  parseFeatureFinalState,
  type FeatureCardExtraItem,
  type FeatureFinalChange,
  type FeatureFinalDecision,
  type FeatureFinalItem,
  type FeatureFinalPayload,
  type FeatureFinalState,
  type FeatureRecord,
} from "@/types/features";
import { normalizeProjectStage } from "@/types/project";
import { buildRoleContext } from "../context";
import { generateStructuredFromGateway } from "../gateway";
import type { RunUsageTotals } from "../runs";
import {
  AiGatewayError,
  featureFinalRevisionSchema,
  isAbortLikeError,
  RunAbortedError,
} from "../schemas";
import { assertValidTransition } from "./state-machine";

export const FEATURES_FINAL_DECISION_KEY = "features_final";
export const FEATURES_PENDING_CLARIFICATION_KEY =
  "features_pending_clarification";

interface PendingClarificationDecision {
  extras: string[];
  note: string;
  unknownCodes: string[];
  updatedAt: string;
}

export interface ApplyFeatureNotesOptions {
  db: AppDatabase;
  projectId: string;
  modelId: string;
  note: string;
  checkedExtras: ReadonlyArray<FeatureCardExtraItem>;
  originMessageId?: string | null;
  abortSignal?: AbortSignal;
  onProgress?: (progress: { step: number; total: number; label: string }) => void;
  now?: Date;
}

export type ApplyFeatureNotesResult =
  | {
      kind: "clarification";
      messageId: string;
      clarificationText: string;
      unknownCodes: string[];
      usage: RunUsageTotals;
    }
  | {
      kind: "card";
      messageId: string;
      supersededCardIds: string[];
      payload: FeatureFinalPayload;
      state: FeatureFinalState;
      usage: RunUsageTotals;
    };

function mergeUniqueExtraTexts(
  base: ReadonlyArray<string>,
  incoming: ReadonlyArray<FeatureCardExtraItem>
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of base) {
    const trimmed = raw.trim().slice(0, 200);
    const key = normalizeFeatureName(trimmed);
    if (trimmed && key && !seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  for (const extra of incoming) {
    if (!extra.checked) {
      continue;
    }
    const trimmed = extra.text.trim().slice(0, 200);
    const key = normalizeFeatureName(trimmed);
    if (trimmed && key && !seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  return result;
}

function readPendingClarification(
  db: AppDatabase,
  projectId: string
): PendingClarificationDecision | null {
  const raw = getProjectDecision<unknown>(
    db,
    projectId,
    FEATURES_PENDING_CLARIFICATION_KEY
  );
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const extras = Array.isArray(rec.extras)
    ? rec.extras.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0
      )
    : [];
  const unknownCodes = Array.isArray(rec.unknownCodes)
    ? rec.unknownCodes.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0
      )
    : [];
  return {
    extras,
    note: typeof rec.note === "string" ? rec.note : "",
    unknownCodes,
    updatedAt: typeof rec.updatedAt === "string" ? rec.updatedAt : "",
  };
}

export function hasPendingFeatureClarification(
  db: AppDatabase,
  projectId: string
): boolean {
  return readPendingClarification(db, projectId) !== null;
}

function buildFeatureRevisionPrompt(input: {
  features: ReadonlyArray<FeatureRecord>;
  checkedExtras: ReadonlyArray<string>;
  note: string;
}): string {
  const featureLines = input.features.map((feat) => {
    const status = feat.selected === 1 ? "dipilih" : "tidak dipilih";
    return `${feat.code} [${feat.category}/${feat.tier}/${status}] ${feat.name} — ${feat.description}`;
  });

  const sections: string[] = [
    `Daftar fitur saat ini:\n${featureLines.join("\n")}`,
    `Fitur tambahan dicentang:\n${
      input.checkedExtras.length > 0
        ? input.checkedExtras.map((text) => `- ${text}`).join("\n")
        : "(tidak ada)"
    }`,
    `Catatan pengguna:\n${input.note.trim() || "(tidak ada catatan)"}`,
    "Terapkan catatan pengguna hanya pada kode fitur yang benar-benar ada di daftar fitur saat ini. Jangan mengubah status centang fitur. Jika ada kode fitur (seperti F-999) yang tidak ditemukan di daftar, jangan menebak: set needsClarification=true dan tulis clarificationQuestion yang sopan menyebutkan kode yang tidak ditemukan.",
  ];

  return sections.join("\n\n");
}

function buildClarificationText(
  unknownCodes: ReadonlyArray<string>,
  aiQuestion?: string
): string {
  const cleanedAi = aiQuestion?.trim();
  if (cleanedAi) {
    const mentionsAllMissing = unknownCodes.every((code) =>
      cleanedAi.toUpperCase().includes(code.toUpperCase())
    );
    if (mentionsAllMissing) {
      return cleanedAi;
    }
  }

  if (unknownCodes.length > 0) {
    const codeList = unknownCodes.join(", ");
    return `Saya menemukan rujukan kode fitur yang tidak ada di daftar: **${codeList}**. Mohon konfirmasi kode fitur yang sebenarnya ingin diubah, atau jelaskan apakah fitur tersebut perlu ditambahkan sebagai fitur baru.`;
  }

  return (
    cleanedAi ||
    "Catatanmu perlu klarifikasi tambahan sebelum saya menerapkan perubahan. Mohon sebutkan kode fitur yang dimaksud atau jelaskan perubahannya dengan lebih spesifik."
  );
}

function buildFinalCardSummaryMd(payload: FeatureFinalPayload): string {
  const changeCount = payload.changes.length;
  if (changeCount > 0) {
    return `Ringkasan fitur final siap dikonfirmasi: **${payload.totalSelected} fitur terpilih** dalam **${payload.categories.length} kategori** dengan **${changeCount} perubahan** diterapkan.`;
  }
  return `Ringkasan fitur final siap dikonfirmasi: **${payload.totalSelected} fitur terpilih** dalam **${payload.categories.length} kategori**.`;
}

function toFinalPayload(
  allFeatures: ReadonlyArray<FeatureRecord>,
  changes: FeatureFinalChange[],
  note: string,
  summaryNote: string | null
): FeatureFinalPayload {
  const selected = allFeatures.filter((feat) => feat.selected === 1);
  const categories: string[] = [];
  const items: FeatureFinalItem[] = [];

  for (const feat of selected) {
    if (!categories.includes(feat.category)) {
      categories.push(feat.category);
    }
    items.push({
      code: feat.code,
      name: feat.name,
      description: feat.description,
      category: feat.category,
      tier: feat.tier,
      effort: feat.effort,
      source: feat.source,
    });
  }

  return {
    categories,
    features: items,
    totalSelected: items.length,
    changes,
    note: note.trim() || null,
    summaryNote,
  };
}

/**
 * Menerapkan catatan pengguna dan fitur tambahan tercentang ke daftar fitur
 * proyek, lalu menghasilkan kartu `fitur_final` baru atau pesan klarifikasi
 * bila ada kode fitur yang tidak ditemukan (PRD FR-21).
 */
export async function applyFeatureNotesPipeline(
  options: ApplyFeatureNotesOptions
): Promise<ApplyFeatureNotesResult> {
  const { db, projectId, modelId } = options;
  const now = options.now ?? new Date();
  const existingFeatures = listProjectFeatures(db, projectId);
  const pending = readPendingClarification(db, projectId);
  const mergedExtras = mergeUniqueExtraTexts(
    pending?.extras ?? [],
    options.checkedExtras
  );
  const trimmedNote = options.note.trim();

  const existingByCode = new Map<string, FeatureRecord>();
  const existingCodes: string[] = [];
  for (const feat of existingFeatures) {
    const canonical = normalizeFeatureCodeRef(feat.code);
    existingByCode.set(canonical, feat);
    existingCodes.push(feat.code);
  }

  const unknownCodes = findUnknownFeatureCodes(trimmedNote, existingCodes);
  const usage: RunUsageTotals = {
    tokensIn: 0,
    tokensOut: 0,
    estimated: false,
  };

  if (options.abortSignal?.aborted) {
    throw new RunAbortedError("Pemrosesan catatan fitur dibatalkan.");
  }

  // Jalur cepat tanpa panggilan AI bila tidak ada catatan maupun fitur tambahan.
  if (!trimmedNote && mergedExtras.length === 0) {
    const payload = toFinalPayload(existingFeatures, [], "", null);
    if (payload.totalSelected === 0) {
      throw new AiGatewayError(
        "VALIDATION",
        "Tidak ada fitur terpilih untuk dirangkum.",
        422
      );
    }

    deleteProjectDecision(db, projectId, FEATURES_PENDING_CLARIFICATION_KEY);
    const supersededCardIds = markCardsSupersededByType(
      db,
      projectId,
      "fitur_final"
    );
    const state: FeatureFinalState = { confirmed: false };
    const cardMessage = insertMessageSequential(db, {
      projectId,
      role: "assistant",
      kind: "card",
      cardType: "fitur_final",
      contentMd: buildFinalCardSummaryMd(payload),
      payloadJson: JSON.stringify(payload),
      stateJson: JSON.stringify(state),
      modelId,
      now,
    });

    return {
      kind: "card",
      messageId: cardMessage.id,
      supersededCardIds,
      payload,
      state,
      usage,
    };
  }

  options.onProgress?.({
    step: 1,
    total: 1,
    label: "Menerapkan catatan pada daftar fitur",
  });

  const baseContext = await buildRoleContext({
    db,
    projectId,
    role: "fitur",
    modelId,
    stage: "fitur",
    originMessageId: options.originMessageId ?? null,
    extraSystemInstruction:
      "[FITUR_FINAL] Terapkan catatan pengguna dan fitur tambahan tercentang ke daftar fitur saat ini. Ubah hanya fitur dengan kode yang benar-benar ada, tambahkan fitur baru tanpa menulis kode fitur (kode dialokasikan otomatis), dan hormati pilihan centang. Jika ada kode fitur yang tidak ada di daftar, jangan menebak: set needsClarification=true dan minta klarifikasi.",
    abortSignal: options.abortSignal,
  });

  const promptText = buildFeatureRevisionPrompt({
    features: existingFeatures,
    checkedExtras: mergedExtras,
    note: trimmedNote,
  });

  try {
    const aiResult = await generateStructuredFromGateway({
      db,
      modelId,
      system: baseContext.system,
      messages: [{ role: "user", content: promptText }],
      schema: featureFinalRevisionSchema,
      temperature: 0.2,
      abortSignal: options.abortSignal,
    });

    usage.tokensIn += aiResult.usage.tokensIn;
    usage.tokensOut += aiResult.usage.tokensOut;
    usage.estimated = usage.estimated || aiResult.usage.estimated;

    const aiData = aiResult.data;
    const unknownFromAi: string[] = [];
    for (const upd of aiData.updates) {
      const canonical = normalizeFeatureCodeRef(upd.code);
      if (!existingByCode.has(canonical) && !unknownFromAi.includes(canonical)) {
        unknownFromAi.push(canonical);
      }
    }

    const allUnknownCodes = Array.from(
      new Set([...unknownCodes, ...unknownFromAi])
    );

    if (allUnknownCodes.length > 0 || aiData.needsClarification) {
      const clarificationText = buildClarificationText(
        allUnknownCodes,
        aiData.clarificationQuestion
      );

      const pendingPayload: PendingClarificationDecision = {
        extras: mergedExtras,
        note: trimmedNote,
        unknownCodes: allUnknownCodes,
        updatedAt: now.toISOString(),
      };
      upsertProjectDecision(
        db,
        projectId,
        FEATURES_PENDING_CLARIFICATION_KEY,
        pendingPayload,
        now
      );

      const clarificationMessage = insertMessageSequential(db, {
        projectId,
        role: "assistant",
        kind: "text",
        contentMd: clarificationText,
        modelId,
        now,
      });

      return {
        kind: "clarification",
        messageId: clarificationMessage.id,
        clarificationText,
        unknownCodes: allUnknownCodes,
        usage,
      };
    }

    const updateReasonByCode = new Map<string, string>();
    const updates: FeatureDetailUpdateInput[] = [];
    for (const upd of aiData.updates) {
      const canonical = normalizeFeatureCodeRef(upd.code);
      const existing = existingByCode.get(canonical);
      if (!existing || existing.locked === 1) {
        continue;
      }
      updates.push({
        code: existing.code,
        ...(upd.name ? { name: upd.name } : {}),
        ...(upd.description ? { description: upd.description } : {}),
      });
      if (upd.reason.trim()) {
        updateReasonByCode.set(existing.code.toUpperCase(), upd.reason.trim());
      }
    }

    const existingNames = new Set(
      existingFeatures.map((feat) => normalizeFeatureName(feat.name))
    );
    const additionKeys = new Set<string>();
    const additionReasonByKey = new Map<string, string>();
    const additions: AppendUserFeatureInput[] = [];

    for (const add of aiData.additions) {
      const key = normalizeFeatureName(add.name);
      if (!key || existingNames.has(key) || additionKeys.has(key)) {
        continue;
      }
      additionKeys.add(key);
      additions.push({
        name: add.name,
        description: add.description,
        category: add.category,
        tier: add.tier,
        effort: add.effort,
        selected: true,
      });
      if (add.reason?.trim()) {
        additionReasonByKey.set(key, add.reason.trim());
      }
    }

    // Pastikan setiap fitur tambahan yang dicentang pengguna tetap masuk
    // meskipun model melewatkannya dalam daftar additions.
    for (const extraText of mergedExtras) {
      const name = extraText.trim().slice(0, 60);
      const key = normalizeFeatureName(name);
      if (!key || existingNames.has(key) || additionKeys.has(key)) {
        continue;
      }
      additionKeys.add(key);
      additions.push({
        name,
        description: extraText.trim().slice(0, 200),
        category: "Fitur Tambahan",
        tier: "MVP",
        effort: "S",
        selected: true,
      });
      additionReasonByKey.set(key, "Ditambahkan dari daftar fitur tambahan pengguna.");
    }

    const applied = applyFeatureRevisions(db, projectId, {
      updates,
      additions,
      now,
    });

    const changes: FeatureFinalChange[] = [];
    for (const item of applied.updated) {
      const fallbackSummary =
        item.before.name !== item.after.name &&
        item.before.description !== item.after.description
          ? "Nama dan deskripsi diperbarui sesuai catatan."
          : item.before.name !== item.after.name
            ? `Nama diubah dari "${item.before.name}" menjadi "${item.after.name}".`
            : "Deskripsi diperbarui sesuai catatan.";
      changes.push({
        kind: "updated",
        code: item.after.code,
        name: item.after.name,
        ...(item.before.name !== item.after.name
          ? { previousName: item.before.name }
          : {}),
        description: item.after.description,
        ...(item.before.description !== item.after.description
          ? { previousDescription: item.before.description }
          : {}),
        summary:
          updateReasonByCode.get(item.after.code.toUpperCase()) ??
          fallbackSummary,
      });
    }

    for (const added of applied.added) {
      const key = normalizeFeatureName(added.name);
      changes.push({
        kind: "added",
        code: added.code,
        name: added.name,
        category: added.category,
        summary:
          additionReasonByKey.get(key) ??
          "Fitur baru ditambahkan sesuai permintaan pengguna.",
      });
    }

    const refreshedFeatures = listProjectFeatures(db, projectId);
    const payload = toFinalPayload(
      refreshedFeatures,
      changes,
      trimmedNote,
      aiData.summaryNote?.trim() || null
    );
    if (payload.totalSelected === 0) {
      throw new AiGatewayError(
        "VALIDATION",
        "Tidak ada fitur terpilih untuk dirangkum.",
        422
      );
    }

    deleteProjectDecision(db, projectId, FEATURES_PENDING_CLARIFICATION_KEY);
    const supersededCardIds = markCardsSupersededByType(
      db,
      projectId,
      "fitur_final"
    );

    const state: FeatureFinalState = { confirmed: false };
    const cardMessage = insertMessageSequential(db, {
      projectId,
      role: "assistant",
      kind: "card",
      cardType: "fitur_final",
      contentMd: buildFinalCardSummaryMd(payload),
      payloadJson: JSON.stringify(payload),
      stateJson: JSON.stringify(state),
      modelId,
      now,
    });

    return {
      kind: "card",
      messageId: cardMessage.id,
      supersededCardIds,
      payload,
      state,
      usage,
    };
  } catch (error) {
    if (isAbortLikeError(error)) {
      throw new RunAbortedError("Pemrosesan catatan fitur dibatalkan.");
    }
    logger.warn("Pipeline penerapan catatan fitur gagal", {
      projectId,
      error,
    });
    throw error;
  }
}

export interface ConfirmFinalFeaturesResult {
  messageId: string;
  confirmationText: string;
  decision: FeatureFinalDecision;
  stage: "stack";
}

/**
 * Mengunci seluruh fitur proyek, menyimpan ringkasan fitur final ke
 * `decisions.features_final` (menggantikan ringkasan lama bila ada),
 * menandai kartu aktif sebagai dikonfirmasi, dan memindahkan tahap ke `stack`.
 */
export function confirmFinalFeatures(
  db: AppDatabase,
  projectId: string,
  options?: { modelId?: string | null; now?: Date }
): ConfirmFinalFeaturesResult {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();

  const activeCard = getActiveCardMessage(db, projectId, "fitur_final");
  if (!activeCard) {
    throw new AiGatewayError(
      "CONFLICT",
      "Belum ada ringkasan fitur final aktif untuk dikonfirmasi.",
      409
    );
  }

  const cardState = parseFeatureFinalState(activeCard.state_json);
  if (cardState.confirmed) {
    throw new AiGatewayError(
      "CONFLICT",
      "Fitur final sudah dikonfirmasi sebelumnya.",
      409
    );
  }

  const cardPayload = parseFeatureFinalPayload(activeCard.payload_json);
  if (!cardPayload || cardPayload.features.length === 0) {
    throw new AiGatewayError(
      "CONFLICT",
      "Ringkasan fitur final tidak valid atau kosong.",
      409
    );
  }

  assertValidTransition("fitur", "stack", true);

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
      if (currentStage !== "fitur") {
        throw new AiGatewayError(
          "CONFLICT",
          `Tahap proyek sudah berubah menjadi "${currentStage}".`,
          409
        );
      }

      const selectedFeatures = listProjectFeatures(txDb, projectId).filter(
        (feat) => feat.selected === 1
      );
      if (selectedFeatures.length === 0) {
        throw new AiGatewayError(
          "VALIDATION",
          "Pilih minimal satu fitur sebelum konfirmasi.",
          422
        );
      }

      lockProjectFeatures(txDb, projectId);

      const categories: string[] = [];
      const finalItems: FeatureFinalItem[] = [];
      for (const feat of selectedFeatures) {
        if (!categories.includes(feat.category)) {
          categories.push(feat.category);
        }
        finalItems.push({
          code: feat.code,
          name: feat.name,
          description: feat.description,
          category: feat.category,
          tier: feat.tier,
          effort: feat.effort,
          source: feat.source,
        });
      }

      const nextDecision: FeatureFinalDecision = {
        sourceMessageId: activeCard.id,
        categories,
        totalSelected: finalItems.length,
        features: finalItems,
        changes: cardPayload.changes,
        summaryNote: cardPayload.summaryNote ?? null,
        confirmedAt: nowIso,
      };

      upsertProjectDecision(
        txDb,
        projectId,
        FEATURES_FINAL_DECISION_KEY,
        nextDecision,
        now
      );
      deleteProjectDecision(
        txDb,
        projectId,
        FEATURES_PENDING_CLARIFICATION_KEY
      );

      const nextState: FeatureFinalState = {
        confirmed: true,
        confirmedAt: nowIso,
      };
      tx.update(messages)
        .set({ state_json: JSON.stringify(nextState) })
        .where(
          and(
            eq(messages.project_id, projectId),
            eq(messages.id, activeCard.id),
            eq(messages.kind, "card")
          )
        )
        .run();

      const updatedProject = tx
        .update(projects)
        .set({ stage: "stack", updated_at: nowIso })
        .where(and(eq(projects.id, projectId), eq(projects.stage, "fitur")))
        .run();

      if (updatedProject.changes === 0) {
        throw new AiGatewayError(
          "CONFLICT",
          "Gagal memindahkan tahap proyek ke Stack.",
          409
        );
      }

      return nextDecision;
    },
    { behavior: "immediate" }
  );

  const confirmationText = `Fitur final dikonfirmasi dan dikunci: **${decision.totalSelected} fitur terpilih** dalam **${decision.categories.length} kategori**. Tahap proyek berpindah ke **Stack**.`;
  const message = insertMessageSequential(db, {
    projectId,
    role: "assistant",
    kind: "text",
    contentMd: confirmationText,
    modelId: options?.modelId ?? null,
    now,
  });

  return {
    messageId: message.id,
    confirmationText,
    decision,
    stage: "stack",
  };
}
