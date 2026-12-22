import type { ModelMessage } from "ai";
import { logger } from "@/lib/logger";
import type { AttachmentRow } from "@/server/db/attachments";
import type { AppDatabase } from "@/server/db/client";
import { getProjectDecision } from "@/server/db/decisions";
import {
  deduplicateFeatures,
  listProjectFeatures,
  replaceDraftFeaturesFromPipeline,
  type DraftFeatureInput,
} from "@/server/db/features";
import {
  getFirstUserMessage,
  insertMessageSequential,
  markCardsSupersededByType,
} from "@/server/db/messages";
import {
  buildDefaultFeatureCardState,
  FEATURE_MAX_BATCH_SIZE,
  FEATURE_MAX_TOTAL,
  FEATURE_MIN_TOTAL,
  FEATURE_SCALE_TARGETS,
  type FeatureCardItem,
  type FeatureCardPayload,
  type FeatureCardState,
  type FeatureScale,
} from "@/types/features";
import { buildRoleContext } from "../context";
import { generateStructuredFromGateway } from "../gateway";
import type { RunUsageTotals } from "../runs";
import { AiGatewayError, featureBatchSchema, isAbortLikeError, RunAbortedError } from "../schemas";
import { attachImagesToLatestUserMessage, type AnalisisDescriptionDecision } from "./analisis";

export interface CategoryBatchPlan {
  category: string;
  targetCount: number;
}

const CATEGORY_PLANS: Record<FeatureScale, ReadonlyArray<CategoryBatchPlan>> = {
  kecil: [
    { category: "Fitur Inti", targetCount: 8 },
    { category: "Akses & Keamanan", targetCount: 6 },
    { category: "Pengelolaan Data", targetCount: 8 },
    { category: "Antarmuka & Pengalaman", targetCount: 6 },
  ],
  sedang: [
    { category: "Fitur Inti Pengguna", targetCount: 14 },
    { category: "Akses & Keamanan", targetCount: 10 },
    { category: "Pengelolaan Data", targetCount: 12 },
    { category: "Alur Kerja & Otomasi", targetCount: 10 },
    { category: "Laporan & Pengaturan", targetCount: 10 },
  ],
  besar: [
    { category: "Fitur Inti Pengguna", targetCount: 20 },
    { category: "Akses, Peran & Keamanan", targetCount: 16 },
    { category: "Pengelolaan Data & Pencarian", targetCount: 20 },
    { category: "Alur Kerja & Kolaborasi", targetCount: 18 },
    { category: "Analitik, Laporan & Ekspor", targetCount: 16 },
    { category: "Integrasi & Administrasi", targetCount: 16 },
  ],
};

/**
 * Mendeteksi perkiraan skala proyek (`kecil` | `sedang` | `besar`) dari
 * teks analisis atau deskripsi proyek pengguna.
 */
export function detectProjectScaleFromText(
  ...texts: ReadonlyArray<string | null | undefined>
): FeatureScale {
  const combined = texts
    .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
    .join("\n")
    .toLowerCase();

  if (!combined) {
    return "sedang";
  }

  // Periksa frasa eksplisit dari hasil tahap Analisis terlebih dahulu.
  if (
    /skala\s*[:\-–]?\s*besar\b/.test(combined) ||
    /\bskala besar\b/.test(combined) ||
    /\benterprise\b/.test(combined) ||
    /\bmulti[- ]tenant\b/.test(combined)
  ) {
    return "besar";
  }
  if (
    /skala\s*[:\-–]?\s*kecil\b/.test(combined) ||
    /\bskala kecil\b/.test(combined) ||
    /\bmvp sederhana\b/.test(combined) ||
    /\baplikasi sederhana\b/.test(combined)
  ) {
    return "kecil";
  }
  if (
    /skala\s*[:\-–]?\s*sedang\b/.test(combined) ||
    /\bskala sedang\b/.test(combined)
  ) {
    return "sedang";
  }

  const wordCount = combined.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 18) {
    return "kecil";
  }
  if (wordCount >= 180) {
    return "besar";
  }
  return "sedang";
}

export function getCategoryBatchPlan(scale: FeatureScale): ReadonlyArray<CategoryBatchPlan> {
  return CATEGORY_PLANS[scale];
}

/**
 * Menjaga agar jumlah fitur akhir tetap berada di dalam batas skala (dan 20-150 global),
 * dengan selalu memprioritaskan fitur sumber `user` dan tingkat `MVP`.
 */
export function clampFeatureCount(
  items: ReadonlyArray<DraftFeatureInput>,
  maxTotal: number
): DraftFeatureInput[] {
  const effectiveMax = Math.max(
    FEATURE_MIN_TOTAL,
    Math.min(FEATURE_MAX_TOTAL, Math.floor(maxTotal))
  );
  if (items.length <= effectiveMax) {
    return [...items];
  }

  const scored = items.map((item, index) => {
    let priority = 0;
    if (item.source === "user") {
      priority += 4;
    }
    if (item.tier === "MVP") {
      priority += 2;
    }
    return { item, index, priority };
  });

  const keepIndexes = new Set(
    [...scored]
      .sort((a, b) => b.priority - a.priority || a.index - b.index)
      .slice(0, effectiveMax)
      .map((entry) => entry.index)
  );

  return items.filter((_, index) => keepIndexes.has(index));
}

function resolveProjectDescriptionText(db: AppDatabase, projectId: string): string {
  const decision = getProjectDecision<AnalisisDescriptionDecision | string>(
    db,
    projectId,
    "description"
  );
  if (typeof decision === "string" && decision.trim()) {
    return decision.trim();
  }
  if (decision && typeof decision === "object") {
    const parts = [decision.text, decision.input]
      .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
      .map((part) => part.trim());
    if (parts.length > 0) {
      return parts.join("\n\nCatatan tambahan pengguna:\n");
    }
  }
  const firstUser = getFirstUserMessage(db, projectId);
  return firstUser?.content_md.trim() ?? "";
}

function sanitizeBatchItem(
  raw: {
    name: string;
    description: string;
    category: string;
    tier: "MVP" | "Lanjutan";
    effort: "R" | "S" | "T";
    source: "user" | "ai";
  },
  fallbackCategory: string
): DraftFeatureInput {
  return {
    name: raw.name.trim().slice(0, 60),
    description: raw.description.trim().slice(0, 200),
    category: raw.category.trim() || fallbackCategory,
    tier: raw.tier,
    effort: raw.effort,
    source: raw.source,
  };
}

function buildCategoryPromptText(input: {
  descriptionText: string;
  category: string;
  targetCount: number;
  scale: FeatureScale;
  instruction?: string | null;
  existingNames: ReadonlyArray<string>;
  previousFeatureSummary?: string | null;
  isTopUp?: boolean;
}): string {
  const clampedCount = Math.max(1, Math.min(FEATURE_MAX_BATCH_SIZE, input.targetCount));
  const target = FEATURE_SCALE_TARGETS[input.scale];
  const sections: string[] = [
    `Deskripsi proyek:\n${input.descriptionText || "Aplikasi web sesuai percakapan proyek."}`,
    `Skala proyek: ${target.label} (target total ${target.min}-${target.max} fitur).`,
    input.isTopUp
      ? `Buat ${clampedCount} fitur tambahan yang BELUM ADA untuk melengkapi daftar fitur proyek (maks ${FEATURE_MAX_BATCH_SIZE} item). Gunakan kategori relevan: ${input.category}.`
      : `Susun tepat ${clampedCount} fitur konkret untuk kategori berikut (maks ${FEATURE_MAX_BATCH_SIZE} item).`,
    `Kategori: ${input.category}`,
    `Jumlah: ${clampedCount}`,
    "Tandai source=\"user\" untuk fitur yang diminta eksplisit pada deskripsi/instruksi pengguna, dan source=\"ai\" untuk rekomendasi tambahan.",
    "Jangan menulis kode fitur (seperti F-001). Nama maks 60 karakter, deskripsi maks 200 karakter.",
  ];

  if (input.instruction && input.instruction.trim()) {
    sections.push(`Instruksi revisi dari pengguna:\n${input.instruction.trim()}`);
  }

  if (input.previousFeatureSummary && input.previousFeatureSummary.trim()) {
    sections.push(`Daftar fitur sebelumnya (sesuaikan dengan instruksi pengguna):\n${input.previousFeatureSummary.trim()}`);
  }

  if (input.existingNames.length > 0) {
    const sample = input.existingNames.slice(-80);
    sections.push(
      `Hindari duplikasi dengan fitur yang sudah ada:\n- ${sample.join("\n- ")}`
    );
  }

  return sections.join("\n\n");
}

function buildFeatureCardSummaryMd(payload: FeatureCardPayload): string {
  const scaleLabel = FEATURE_SCALE_TARGETS[payload.scale].label;
  const base = `Daftar fitur berhasil disusun: **${payload.totalCount} fitur** dalam **${payload.categories.length} kategori** (skala ${scaleLabel}).`;
  if (payload.instruction && payload.instruction.trim()) {
    return `${base} Kartu sebelumnya ditandai Digantikan sesuai instruksimu.`;
  }
  return `${base} Fitur MVP dan permintaanmu sudah dicentang secara default.`;
}

export interface GenerateFeatureListOptions {
  db: AppDatabase;
  projectId: string;
  modelId: string;
  instruction?: string | null;
  originMessageId?: string | null;
  attachmentRows?: ReadonlyArray<AttachmentRow>;
  modelSupportsImage?: boolean;
  scaleOverride?: FeatureScale;
  abortSignal?: AbortSignal;
  onProgress?: (progress: { step: number; total: number; label: string }) => void;
  now?: Date;
}

export interface GenerateFeatureListResult {
  messageId: string;
  supersededCardIds: string[];
  payload: FeatureCardPayload;
  state: FeatureCardState;
  usage: RunUsageTotals;
}

/**
 * Pipeline Perencana Fitur (PRD FR-20, FR-34):
 * - Pembuatan per kategori (maks 25 item per panggilan)
 * - Penggabungan & deduplikasi berdasarkan nama ternormalisasi
 * - Top-up otomatis bila di bawah batas skala (atau 20 global)
 * - Pemangkasan aman bila melebihi batas skala (atau 150 global),
 *   memprioritaskan source `user` dan tier `MVP`
 * - Pengalokasian kode `F-001` dst. oleh kode (tidak pernah dipakai ulang)
 * - Menandai kartu `fitur` lama sebagai `superseded` (Digantikan) hanya setelah
 *   kartu baru selesai dan valid
 */
export async function generateFeatureListPipeline(
  options: GenerateFeatureListOptions
): Promise<GenerateFeatureListResult> {
  const { db, projectId, modelId } = options;
  const descriptionText = resolveProjectDescriptionText(db, projectId);
  const existingFeatures = listProjectFeatures(db, projectId);
  const previousFeatureSummary =
    existingFeatures.length > 0
      ? existingFeatures
          .slice(0, 60)
          .map((feat) => `${feat.code} [${feat.category}/${feat.tier}] ${feat.name}`)
          .join("\n")
      : null;

  const scale =
    options.scaleOverride ??
    detectProjectScaleFromText(descriptionText, options.instruction);
  const scaleTarget = FEATURE_SCALE_TARGETS[scale];
  const categoryPlan = getCategoryBatchPlan(scale);
  const totalSteps = categoryPlan.length;

  const usage: RunUsageTotals = {
    tokensIn: 0,
    tokensOut: 0,
    estimated: false,
  };

  const baseContext = await buildRoleContext({
    db,
    projectId,
    role: "fitur",
    modelId,
    stage: "fitur",
    originMessageId: options.originMessageId ?? null,
    extraSystemInstruction:
      "Hasilkan daftar fitur terstruktur per kategori sesuai jumlah yang diminta. Setiap batch maksimal 25 item. Pastikan fitur berasal dari deskripsi pengguna (source: user) dan rekomendasi relevan (source: ai).",
    abortSignal: options.abortSignal,
  });

  const collected: DraftFeatureInput[] = [];
  const usedNames: string[] = [];

  const runBatchCall = async (params: {
    category: string;
    targetCount: number;
    isTopUp?: boolean;
    step: number;
    total: number;
  }): Promise<void> => {
    if (options.abortSignal?.aborted) {
      throw new RunAbortedError("Pembuatan daftar fitur dibatalkan.");
    }

    options.onProgress?.({
      step: params.step,
      total: params.total,
      label: params.isTopUp
        ? `Melengkapi fitur: ${params.category}`
        : `Menyusun fitur: ${params.category}`,
    });

    const promptText = buildCategoryPromptText({
      descriptionText,
      category: params.category,
      targetCount: params.targetCount,
      scale,
      instruction: options.instruction,
      existingNames: usedNames,
      previousFeatureSummary,
      isTopUp: params.isTopUp,
    });

    let messages: ModelMessage[] = [{ role: "user", content: promptText }];
    if (
      params.step === 1 &&
      options.attachmentRows &&
      options.attachmentRows.length > 0
    ) {
      messages = attachImagesToLatestUserMessage(messages, options.attachmentRows, {
        modelSupportsImage: options.modelSupportsImage ?? false,
      });
    }

    const batchResult = await generateStructuredFromGateway({
      db,
      modelId,
      system: baseContext.system,
      messages,
      schema: featureBatchSchema,
      temperature: 0.3,
      abortSignal: options.abortSignal,
    });

    usage.tokensIn += batchResult.usage.tokensIn;
    usage.tokensOut += batchResult.usage.tokensOut;
    usage.estimated = usage.estimated || batchResult.usage.estimated;

    for (const rawItem of batchResult.data.features.slice(0, FEATURE_MAX_BATCH_SIZE)) {
      const item = sanitizeBatchItem(rawItem, params.category);
      collected.push(item);
      usedNames.push(item.name);
    }
  };

  try {
    for (let i = 0; i < categoryPlan.length; i += 1) {
      const entry = categoryPlan[i];
      if (!entry) {
        continue;
      }
      await runBatchCall({
        category: entry.category,
        targetCount: entry.targetCount,
        step: i + 1,
        total: totalSteps,
      });
    }

    let merged = deduplicateFeatures(collected);

    // Top-up maksimal 2 kali bila hasil deduplikasi masih di bawah target minimum skala.
    const maxTopUps = 2;
    for (let attempt = 1; attempt <= maxTopUps && merged.length < scaleTarget.min; attempt += 1) {
      const gap = Math.max(1, Math.min(FEATURE_MAX_BATCH_SIZE, scaleTarget.min - merged.length + 2));
      const fallbackCategory =
        categoryPlan[attempt % categoryPlan.length]?.category ?? "Fitur Tambahan";
      await runBatchCall({
        category: fallbackCategory,
        targetCount: gap,
        isTopUp: true,
        step: totalSteps,
        total: totalSteps,
      });
      merged = deduplicateFeatures(collected);
    }

    if (merged.length < FEATURE_MIN_TOTAL) {
      throw new AiGatewayError(
        "OUTPUT_INCOMPLETE",
        `Jumlah fitur unik yang dihasilkan (${merged.length}) kurang dari batas minimum ${FEATURE_MIN_TOTAL}.`,
        502
      );
    }

    const finalDrafts = clampFeatureCount(merged, scaleTarget.max);

    const now = options.now ?? new Date();
    const insertedFeatures = replaceDraftFeaturesFromPipeline(
      db,
      projectId,
      finalDrafts,
      now
    );

    const categories: string[] = [];
    const cardFeatures: FeatureCardItem[] = [];
    for (const feat of insertedFeatures) {
      if (!categories.includes(feat.category)) {
        categories.push(feat.category);
      }
      cardFeatures.push({
        code: feat.code,
        name: feat.name,
        description: feat.description,
        category: feat.category,
        tier: feat.tier,
        effort: feat.effort,
        source: feat.source,
        defaultSelected: feat.selected === 1,
      });
    }

    const payload: FeatureCardPayload = {
      scale,
      categories,
      features: cardFeatures,
      totalCount: cardFeatures.length,
      instruction: options.instruction?.trim() || null,
    };
    const defaultState = buildDefaultFeatureCardState(payload);
    const summaryMd = buildFeatureCardSummaryMd(payload);

    // Tandai kartu fitur aktif sebelumnya sebagai "Digantikan" hanya setelah kartu baru siap.
    const supersededCardIds = markCardsSupersededByType(db, projectId, "fitur");

    const cardMessage = insertMessageSequential(db, {
      projectId,
      role: "assistant",
      kind: "card",
      cardType: "fitur",
      contentMd: summaryMd,
      payloadJson: JSON.stringify(payload),
      stateJson: JSON.stringify(defaultState),
      modelId,
      now,
    });

    return {
      messageId: cardMessage.id,
      supersededCardIds,
      payload,
      state: defaultState,
      usage,
    };
  } catch (error) {
    if (isAbortLikeError(error)) {
      throw new RunAbortedError("Pembuatan daftar fitur dibatalkan.");
    }
    logger.warn("Pipeline Perencana Fitur gagal", {
      projectId,
      scale,
      collectedCount: collected.length,
      error,
    });
    throw error;
  }
}
