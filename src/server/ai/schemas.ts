import { z } from "zod";
import type { ApiErrorCode } from "@/server/auth/http";

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const hexColorSchema = z
  .string({ error: "Warna wajib berupa string hex 6 digit." })
  .regex(HEX_COLOR_PATTERN, "Warna harus berformat hex 6 digit (contoh: #15803D).");

export const effortLevelSchema = z.enum(["R", "S", "T"]);

// ---------------------------------------------------------------------------
// Skema keluaran AI sesuai PRD bagian 9.3
// ---------------------------------------------------------------------------

export const routerResultSchema = z.object({
  intent: z.enum(["proceed", "discuss", "revise"]),
  reason: z.string().max(120, "Alasan maksimal 120 karakter.").optional(),
});

export const featureBatchItemSchema = z.object({
  name: z
    .string({ error: "Nama fitur wajib diisi." })
    .trim()
    .min(1, "Nama fitur tidak boleh kosong.")
    .max(60, "Nama fitur maksimal 60 karakter."),
  description: z
    .string({ error: "Deskripsi fitur wajib diisi." })
    .trim()
    .min(1, "Deskripsi fitur tidak boleh kosong.")
    .max(200, "Deskripsi fitur maksimal 200 karakter."),
  category: z
    .string({ error: "Kategori fitur wajib diisi." })
    .trim()
    .min(1, "Kategori fitur tidak boleh kosong."),
  tier: z.enum(["MVP", "Lanjutan"]),
  effort: effortLevelSchema,
  source: z.enum(["user", "ai"]),
});

export const featureBatchSchema = z.object({
  features: z
    .array(featureBatchItemSchema)
    .min(1, "Batch fitur minimal memuat 1 item.")
    .max(25, "Batch fitur maksimal memuat 25 item."),
});

export const featureFinalUpdateSchema = z.object({
  code: z
    .string({ error: "Kode fitur wajib diisi." })
    .trim()
    .min(1, "Kode fitur tidak boleh kosong."),
  name: z
    .string()
    .trim()
    .min(1, "Nama fitur tidak boleh kosong.")
    .max(60, "Nama fitur maksimal 60 karakter.")
    .optional(),
  description: z
    .string()
    .trim()
    .min(1, "Deskripsi fitur tidak boleh kosong.")
    .max(200, "Deskripsi fitur maksimal 200 karakter.")
    .optional(),
  reason: z.string().trim().min(1, "Ringkasan perubahan wajib diisi.").max(200),
});

export const featureFinalAdditionSchema = z.object({
  name: z
    .string({ error: "Nama fitur tambahan wajib diisi." })
    .trim()
    .min(1, "Nama fitur tambahan tidak boleh kosong.")
    .max(60, "Nama fitur maksimal 60 karakter."),
  description: z
    .string({ error: "Deskripsi fitur tambahan wajib diisi." })
    .trim()
    .min(1, "Deskripsi fitur tambahan tidak boleh kosong.")
    .max(200, "Deskripsi fitur maksimal 200 karakter."),
  category: z.string().trim().min(1, "Kategori wajib diisi.").max(80),
  tier: z.enum(["MVP", "Lanjutan"]).default("MVP"),
  effort: effortLevelSchema.default("S"),
  source: z.literal("user").default("user"),
  reason: z.string().trim().max(200).optional(),
});

export const featureFinalRevisionSchema = z.object({
  needsClarification: z.boolean().default(false),
  clarificationQuestion: z.string().trim().max(1000).optional(),
  updates: z.array(featureFinalUpdateSchema).max(50).default([]),
  additions: z.array(featureFinalAdditionSchema).max(50).default([]),
  summaryNote: z.string().trim().max(500).optional(),
});

export const stackQuestionOptionSchema = z.object({
  value: z.string().trim().min(1, "Nilai opsi tidak boleh kosong."),
  label: z.string().trim().min(1, "Label opsi tidak boleh kosong."),
  description: z.string().optional(),
  recommended: z.boolean().optional(),
});

export const stackQuestionSchema = z.object({
  id: z.string().trim().min(1, "ID pertanyaan tidak boleh kosong."),
  title: z.string().trim().min(1, "Judul pertanyaan tidak boleh kosong."),
  help: z.string().optional(),
  options: z
    .array(stackQuestionOptionSchema)
    .min(2, "Setiap pertanyaan minimal memiliki 2 pilihan.")
    .max(5, "Setiap pertanyaan maksimal memiliki 5 pilihan."),
  allowCustom: z.literal(true),
});

export const stackQuestionsSchema = z.object({
  questions: z
    .array(stackQuestionSchema)
    .min(4, "Wizard stack minimal memuat 4 pertanyaan.")
    .max(8, "Wizard stack maksimal memuat 8 pertanyaan."),
});

export const stackCandidateItemSchema = z.object({
  layer: z.string().trim().min(1, "Lapisan stack wajib diisi."),
  name: z.string().trim().min(1, "Nama paket/teknologi wajib diisi."),
  ecosystem: z.enum(["npm", "pypi", "runtime", "lain"]),
  purpose: z.string().trim().min(1, "Tujuan wajib diisi."),
  reason: z.string().trim().min(1, "Alasan wajib diisi."),
});

export const stackCandidatesSchema = z.object({
  items: z
    .array(stackCandidateItemSchema)
    .min(1, "Kandidat stack minimal memuat 1 item."),
});

export const stackPlanRowSchema = z.object({
  layer: z.string().trim().min(1),
  choice: z.string().trim().min(1),
  version: z.string().trim().min(1),
  reason: z.string().trim().min(1),
});

export const stackPlanRouteSchema = z.object({
  path: z.string().trim().min(1),
  purpose: z.string().trim().min(1),
});

export const stackPlanSchema = z.object({
  runtime: z.string().trim().min(1, "Runtime wajib diisi."),
  packageManager: z.string().trim().min(1, "Package manager wajib diisi."),
  rows: z.array(stackPlanRowSchema).min(1, "Minimal ada 1 baris stack."),
  routes: z.array(stackPlanRouteSchema),
  installCommand: z.string().trim().min(1, "Perintah instalasi wajib diisi."),
  notes: z.array(z.string()),
});

export const styleOptionSchema = z.object({
  id: z.string().trim().min(1),
  name: z.string().trim().min(1),
  mood: z.string().trim().min(1),
  palette: z.object({
    primary: hexColorSchema,
    secondary: hexColorSchema,
    background: hexColorSchema,
    text: hexColorSchema,
    accent: hexColorSchema,
    dark: z.object({
      background: hexColorSchema,
      text: hexColorSchema,
      primary: hexColorSchema,
      accent: hexColorSchema.optional(),
    }),
  }),
  fonts: z.object({
    heading: z.string().trim().min(1),
    body: z.string().trim().min(1),
    mono: z.string().trim().min(1).optional(),
  }),
  layout: z.string().trim().min(1),
});

export const styleOptionsSchema = z.object({
  options: z
    .array(styleOptionSchema)
    .min(3, "Minimal 3 opsi style.")
    .max(4, "Maksimal 4 opsi style."),
});

export const designTokensSchema = z.object({
  colors: z.object({
    light: z.record(z.string(), hexColorSchema),
    dark: z.record(z.string(), hexColorSchema),
  }),
  fonts: z.object({
    sans: z.string().trim().min(1),
    mono: z.string().trim().min(1).optional(),
    fallbacks: z.array(z.string().trim().min(1)),
  }),
  typeScale: z.array(
    z.object({
      name: z.string().trim().min(1),
      size: z.number().positive(),
      lineHeight: z.number().positive(),
      weight: z.number().int().min(100).max(900),
    })
  ),
  radius: z.record(z.string(), z.number().nonnegative()),
  spacing: z.array(z.number().nonnegative()),
  shadows: z.object({
    light: z.union([z.string(), z.record(z.string(), z.string())]),
    dark: z.union([z.string(), z.record(z.string(), z.string())]),
  }),
  motion: z.object({
    durations: z.union([
      z.record(z.string(), z.union([z.string(), z.number()])),
      z.array(z.union([z.string(), z.number()])),
    ]),
    easing: z.union([z.string(), z.record(z.string(), z.string())]),
  }),
  breakpoints: z.record(z.string(), z.number().positive()),
  components: z.array(
    z.object({
      name: z.string().trim().min(1),
      rules: z.array(z.string()),
    })
  ),
});

export const planStepOutSchema = z.object({
  code: z.string().trim().min(1).optional(),
  phase: z.string().trim().min(1),
  title: z.string().trim().min(1),
  goal: z.string().trim().min(1),
  deliverable: z.string().trim().min(1),
  dependsOn: z.array(z.string()),
  prdRefs: z.array(z.string()),
  doneCriteria: z
    .array(z.string().trim().min(1))
    .min(1, "Setiap langkah minimal memiliki 1 kriteria selesai."),
  effort: effortLevelSchema,
});

export const planOutputSchema = z.object({
  steps: z
    .array(planStepOutSchema)
    .min(8, "PLAN minimal memuat 8 langkah.")
    .max(60, "PLAN maksimal memuat 60 langkah."),
});

export const promptBlockOutSchema = z.object({
  title: z.string().trim().min(1, "Judul prompt wajib diisi."),
  description: z.string().trim().min(1, "Deskripsi prompt wajib diisi."),
  content: z.string().trim().min(1, "Isi prompt wajib diisi."),
});

export const docEditsSchema = z.object({
  edits: z
    .array(
      z.object({
        old: z.string().min(1, "Teks lama (old) tidak boleh kosong."),
        new: z.string(),
      })
    )
    .min(1, "Minimal memuat 1 edit dokumen.")
    .max(20, "Maksimal memuat 20 edit dokumen."),
});

export const fixResultSchema = z.object({
  explanation: z.string().trim().min(1, "Penjelasan perbaikan wajib diisi."),
  prompt: promptBlockOutSchema,
});

export const AI_SCHEMAS = {
  RouterResult: routerResultSchema,
  FeatureBatch: featureBatchSchema,
  StackQuestions: stackQuestionsSchema,
  StackCandidates: stackCandidatesSchema,
  StackPlan: stackPlanSchema,
  StyleOptions: styleOptionsSchema,
  DesignTokens: designTokensSchema,
  PlanOutput: planOutputSchema,
  PromptBlockOut: promptBlockOutSchema,
  DocEdits: docEditsSchema,
  FixResult: fixResultSchema,
} as const;

export type RouterResult = z.infer<typeof routerResultSchema>;
export type FeatureBatch = z.infer<typeof featureBatchSchema>;
export type FeatureFinalRevisionResult = z.infer<
  typeof featureFinalRevisionSchema
>;
export type StackQuestions = z.infer<typeof stackQuestionsSchema>;
export type StackCandidates = z.infer<typeof stackCandidatesSchema>;
export type StackPlan = z.infer<typeof stackPlanSchema>;
export type StyleOptions = z.infer<typeof styleOptionsSchema>;
export type DesignTokens = z.infer<typeof designTokensSchema>;
export type PlanOutput = z.infer<typeof planOutputSchema>;
export type PromptBlockOut = z.infer<typeof promptBlockOutSchema>;
export type DocEdits = z.infer<typeof docEditsSchema>;
export type FixResult = z.infer<typeof fixResultSchema>;

// ---------------------------------------------------------------------------
// Error terstruktur untuk lapisan AI gateway
// ---------------------------------------------------------------------------

export class AiGatewayError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly causeDetail?: string;

  constructor(
    code: ApiErrorCode,
    message: string,
    status: number,
    options?: { cause?: unknown; causeDetail?: string }
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = "AiGatewayError";
    this.code = code;
    this.status = status;
    this.causeDetail = options?.causeDetail;
  }
}

export class RunAbortedError extends Error {
  constructor(message = "Proses AI dibatalkan.") {
    super(message);
    this.name = "RunAbortedError";
  }
}

export function isAbortLikeError(error: unknown): boolean {
  if (error instanceof RunAbortedError) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "AbortError") {
    return true;
  }
  const cause = (error as Error & { cause?: unknown }).cause;
  if (cause instanceof Error && cause.name === "AbortError") {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Ekstraktor JSON seimbang & validasi zod dengan pesan galat perbaikan
// ---------------------------------------------------------------------------

const CODE_FENCE_PATTERN = /```(?:json|JSON)?\s*([\s\S]*?)```/g;

function findFirstBalancedObject(text: string): string | null {
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      if (depth > 0) {
        inString = true;
      }
      continue;
    }

    if (ch === "{") {
      if (depth === 0) {
        start = i;
      }
      depth += 1;
      continue;
    }

    if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          return text.slice(start, i + 1);
        }
      }
    }
  }

  return null;
}

/**
 * Membuang pagar kode markdown (bila ada) lalu mengekstrak objek JSON
 * seimbang pertama dari teks mentah model.
 */
export function extractJsonObject(raw: string): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const fenceMatches = Array.from(trimmed.matchAll(CODE_FENCE_PATTERN));
  for (const match of fenceMatches) {
    const fencedBody = match[1]?.trim() ?? "";
    const candidate = findFirstBalancedObject(fencedBody);
    if (candidate) {
      return candidate;
    }
  }

  // Bila pagar pembuka ada tanpa penutup (mis. respons terpotong), buang baris pembuka saja.
  const withoutOpenFence = trimmed.replace(/^```(?:json|JSON)?\s*/i, "");
  return findFirstBalancedObject(withoutOpenFence);
}

export function formatZodIssuesForRepair(error: z.ZodError): string {
  const lines = error.issues.slice(0, 12).map((issue) => {
    const pathLabel =
      issue.path.length > 0 ? issue.path.map(String).join(".") : "(akar)";
    return `- ${pathLabel}: ${issue.message}`;
  });
  return lines.join("\n");
}

export type JsonValidationResult<T> =
  | { ok: true; data: T; extractedJson: string }
  | {
      ok: false;
      stage: "extract" | "parse" | "schema";
      errorMessage: string;
      extractedJson: string | null;
    };

export function parseAndValidateAiJson<T>(
  raw: string,
  schema: z.ZodType<T>
): JsonValidationResult<T> {
  const extracted = extractJsonObject(raw);
  if (!extracted) {
    return {
      ok: false,
      stage: "extract",
      errorMessage:
        "Tidak ditemukan objek JSON valid yang seimbang dalam jawaban.",
      extractedJson: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted) as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Sintaks JSON salah";
    return {
      ok: false,
      stage: "parse",
      errorMessage: `Gagal mem-parse JSON: ${detail}`,
      extractedJson: extracted,
    };
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    return {
      ok: false,
      stage: "schema",
      errorMessage: `Skema tidak cocok:\n${formatZodIssuesForRepair(result.error)}`,
      extractedJson: extracted,
    };
  }

  return {
    ok: true,
    data: result.data,
    extractedJson: extracted,
  };
}

export function buildJsonSchemaHint(schema: z.ZodType): string {
  try {
    const jsonSchema = z.toJSONSchema(schema);
    return JSON.stringify(jsonSchema);
  } catch {
    return "";
  }
}

export function buildPromptedJsonSystemInstruction(
  baseSystem: string | undefined,
  schema: z.ZodType
): string {
  const schemaHint = buildJsonSchemaHint(schema);
  const parts: string[] = [];

  if (baseSystem && baseSystem.trim().length > 0) {
    parts.push(baseSystem.trim());
  }

  parts.push(
    "Keluarkan hanya satu objek JSON yang valid tanpa teks pengantar, tanpa penjelasan tambahan, dan tanpa pagar kode markdown."
  );

  if (schemaHint) {
    parts.push(`Skema JSON wajib:\n${schemaHint}`);
  }

  return parts.join("\n\n");
}

export function buildJsonRepairPrompt(options: {
  errorMessage: string;
  truncated?: boolean;
}): string {
  const lines = [
    "Jawaban JSON sebelumnya gagal divalidasi.",
    options.truncated
      ? "Catatan: jawaban sebelumnya terpotong karena batas panjang. Pastikan seluruh objek JSON tertutup lengkap dan ringkas."
      : null,
    "Detail kesalahan:",
    options.errorMessage,
    "Perbaiki dan keluarkan hanya satu objek JSON valid yang sesuai skema tanpa pagar kode markdown atau teks lain.",
  ].filter((line): line is string => line !== null);

  return lines.join("\n");
}
