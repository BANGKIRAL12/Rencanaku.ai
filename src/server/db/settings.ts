import { eq } from "drizzle-orm";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { decryptSecret, encryptSecret } from "@/server/auth/crypto";
import {
  DEFAULT_GENERAL_SETTINGS,
  GATEWAY_SETTINGS_LIMITS,
  GENERAL_SETTINGS_LIMITS,
  SETTINGS_KEYS,
  type GeneralSettings,
  type PublicGatewaySettings,
  type SettingsResponse,
  type StructuredOutputMode,
} from "@/types/settings";
import type { AppDatabase } from "./client";
import { modelsCache, settings } from "./schema";

const SPEECH_LANG_PATTERN = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

export interface StoredGatewaySettings {
  name: string;
  baseUrl: string;
  apiKeyEnc: string | null;
  structuredOutput: StructuredOutputMode;
}

export interface GatewayRuntimeConfig {
  name: string;
  baseUrl: string;
  apiKey: string | null;
  hasApiKey: boolean;
  apiKeyLast4: string | null;
  structuredOutput: StructuredOutputMode;
}

const storedGatewaySchema = z.object({
  name: z.string().default(""),
  baseUrl: z.string().default(""),
  apiKeyEnc: z.string().nullable().default(null),
  structuredOutput: z.enum(["native", "prompted", "unknown"]).default("unknown"),
});

const storedGeneralSchema = z.object({
  speechLang: z.string().default(DEFAULT_GENERAL_SETTINGS.speechLang),
  transcriptionModel: z
    .string()
    .default(DEFAULT_GENERAL_SETTINGS.transcriptionModel),
  frameCount: z
    .number()
    .int()
    .min(GENERAL_SETTINGS_LIMITS.frameCountMin)
    .max(GENERAL_SETTINGS_LIMITS.frameCountMax)
    .default(DEFAULT_GENERAL_SETTINGS.frameCount),
  contextBudget: z
    .number()
    .int()
    .min(GENERAL_SETTINGS_LIMITS.contextBudgetMin)
    .max(GENERAL_SETTINGS_LIMITS.contextBudgetMax)
    .default(DEFAULT_GENERAL_SETTINGS.contextBudget),
  autoReview: z.boolean().default(DEFAULT_GENERAL_SETTINGS.autoReview),
  showCost: z.boolean().default(DEFAULT_GENERAL_SETTINGS.showCost),
});

export type NormalizeBaseUrlResult =
  | { ok: true; value: string }
  | { ok: false; message: string };

/**
 * Validasi dan normalisasi Base URL gateway:
 * - wajib skema http atau https
 * - tanpa spasi di dalam URL
 * - tanpa kredensial tertanam (user:pass@host)
 * - localhost dan alamat IP lokal diizinkan
 * - trailing slash dinormalkan (dihapus)
 */
export function normalizeBaseUrl(raw: string): NormalizeBaseUrlResult {
  if (typeof raw !== "string") {
    return {
      ok: false,
      message: "Base URL tidak valid. Gunakan awalan http:// atau https://.",
    };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: "Base URL wajib diisi dengan awalan http:// atau https://.",
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      message: "Base URL tidak boleh berisi spasi.",
    };
  }

  if (trimmed.length > GATEWAY_SETTINGS_LIMITS.baseUrlMax) {
    return {
      ok: false,
      message: `Base URL maksimal ${GATEWAY_SETTINGS_LIMITS.baseUrlMax} karakter.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      message: "Format Base URL tidak valid. Gunakan awalan http:// atau https://.",
    };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      ok: false,
      message: "Base URL wajib diawali http:// atau https://.",
    };
  }

  if (!parsed.hostname) {
    return {
      ok: false,
      message: "Host Base URL tidak valid.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      message: "Base URL tidak boleh memuat username atau password.",
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      message: "Base URL tidak boleh memuat query string atau fragmen (#).",
    };
  }

  const cleanedPath = parsed.pathname.replace(/\/+$/, "");
  return {
    ok: true,
    value: `${parsed.origin}${cleanedPath}`,
  };
}

export const baseUrlSchema = z
  .string({ error: "Base URL wajib berupa teks." })
  .superRefine((value, ctx) => {
    const result = normalizeBaseUrl(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: result.message });
    }
  })
  .transform((value) => {
    const result = normalizeBaseUrl(value);
    return result.ok ? result.value : value.trim();
  });

export const gatewayUpdateSchema = z
  .object({
    name: z
      .string({ error: "Nama gateway wajib berupa teks." })
      .trim()
      .max(
        GATEWAY_SETTINGS_LIMITS.nameMax,
        `Nama gateway maksimal ${GATEWAY_SETTINGS_LIMITS.nameMax} karakter.`
      )
      .optional(),
    baseUrl: baseUrlSchema.optional(),
  })
  .strict();

export const generalUpdateSchema = z
  .object({
    speechLang: z
      .string({ error: "Bahasa suara wajib berupa teks." })
      .trim()
      .min(2, "Bahasa suara minimal 2 karakter (contoh: id-ID).")
      .max(
        GENERAL_SETTINGS_LIMITS.speechLangMax,
        `Bahasa suara maksimal ${GENERAL_SETTINGS_LIMITS.speechLangMax} karakter.`
      )
      .regex(
        SPEECH_LANG_PATTERN,
        "Format bahasa suara tidak valid (contoh: id-ID atau en-US)."
      )
      .optional(),
    transcriptionModel: z
      .string({ error: "Model transkripsi wajib berupa teks." })
      .trim()
      .max(
        GENERAL_SETTINGS_LIMITS.transcriptionModelMax,
        `Model transkripsi maksimal ${GENERAL_SETTINGS_LIMITS.transcriptionModelMax} karakter.`
      )
      .optional(),
    frameCount: z
      .number({ error: "Jumlah frame harus berupa angka." })
      .int("Jumlah frame harus berupa bilangan bulat.")
      .min(
        GENERAL_SETTINGS_LIMITS.frameCountMin,
        `Jumlah frame harus antara ${GENERAL_SETTINGS_LIMITS.frameCountMin} dan ${GENERAL_SETTINGS_LIMITS.frameCountMax}.`
      )
      .max(
        GENERAL_SETTINGS_LIMITS.frameCountMax,
        `Jumlah frame harus antara ${GENERAL_SETTINGS_LIMITS.frameCountMin} dan ${GENERAL_SETTINGS_LIMITS.frameCountMax}.`
      )
      .optional(),
    contextBudget: z
      .number({ error: "Anggaran konteks harus berupa angka." })
      .int("Anggaran konteks harus berupa bilangan bulat.")
      .min(
        GENERAL_SETTINGS_LIMITS.contextBudgetMin,
        `Anggaran konteks harus antara ${GENERAL_SETTINGS_LIMITS.contextBudgetMin} dan ${GENERAL_SETTINGS_LIMITS.contextBudgetMax} token.`
      )
      .max(
        GENERAL_SETTINGS_LIMITS.contextBudgetMax,
        `Anggaran konteks harus antara ${GENERAL_SETTINGS_LIMITS.contextBudgetMin} dan ${GENERAL_SETTINGS_LIMITS.contextBudgetMax} token.`
      )
      .optional(),
    autoReview: z
      .boolean({ error: "Pilihan tinjau dokumen otomatis harus benar atau salah." })
      .optional(),
    showCost: z
      .boolean({ error: "Pilihan tampilkan perkiraan biaya harus benar atau salah." })
      .optional(),
  })
  .strict();

export const updateSettingsSchema = z
  .object({
    gateway: gatewayUpdateSchema.optional(),
    general: generalUpdateSchema.optional(),
    apiKey: z
      .string({ error: "API key wajib berupa teks." })
      .max(
        GATEWAY_SETTINGS_LIMITS.apiKeyMax,
        `API key maksimal ${GATEWAY_SETTINGS_LIMITS.apiKeyMax} karakter.`
      )
      .optional(),
    clearApiKey: z
      .boolean({ error: "Penanda hapus key harus benar atau salah." })
      .optional(),
    defaultModelId: z
      .string({ error: "Model default wajib berupa teks." })
      .trim()
      .max(
        GATEWAY_SETTINGS_LIMITS.modelIdMax,
        `Model default maksimal ${GATEWAY_SETTINGS_LIMITS.modelIdMax} karakter.`
      )
      .nullable()
      .optional(),
  })
  .strict()
  .refine(
    (data) => !(data.clearApiKey === true && data.apiKey && data.apiKey.trim().length > 0),
    {
      message: "Pilih salah satu: isi API key baru atau hapus key.",
      path: ["apiKey"],
    }
  );

export type ParsedUpdateSettings = z.infer<typeof updateSettingsSchema>;

export function maskApiKeyLast4(apiKey: string | null): string | null {
  if (!apiKey || apiKey.length <= 4) {
    return null;
  }
  return apiKey.slice(-4);
}

export function redactSecretValue(
  message: string,
  secret?: string | null
): string {
  if (!secret || secret.length < 4) {
    return message;
  }
  return message.split(secret).join("[REDACTED]");
}

function readRawSetting(db: AppDatabase, key: string): unknown {
  const row = db
    .select({ valueJson: settings.value_json })
    .from(settings)
    .where(eq(settings.key, key))
    .get();

  if (!row) {
    return null;
  }

  try {
    return JSON.parse(row.valueJson) as unknown;
  } catch (error) {
    logger.warn("Nilai pengaturan JSON rusak; memakai default", { key, error });
    return null;
  }
}

function upsertRawSetting(
  db: AppDatabase,
  key: string,
  value: unknown,
  nowIso: string
): void {
  const valueJson = JSON.stringify(value);
  db.insert(settings)
    .values({ key, value_json: valueJson, updated_at: nowIso })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value_json: valueJson, updated_at: nowIso },
    })
    .run();
}

export function getStoredGatewaySettings(db: AppDatabase): StoredGatewaySettings {
  const raw = readRawSetting(db, SETTINGS_KEYS.gateway);
  const parsed = storedGatewaySchema.safeParse(raw);
  if (!parsed.success) {
    return {
      name: "",
      baseUrl: "",
      apiKeyEnc: null,
      structuredOutput: "unknown",
    };
  }
  return parsed.data;
}

export function getGatewayConfig(db: AppDatabase): GatewayRuntimeConfig {
  const stored = getStoredGatewaySettings(db);
  let decryptedKey: string | null = null;
  let hasApiKey = Boolean(stored.apiKeyEnc);

  if (stored.apiKeyEnc) {
    try {
      const value = decryptSecret(stored.apiKeyEnc);
      if (value.length > 0) {
        decryptedKey = value;
      } else {
        hasApiKey = false;
      }
    } catch (error) {
      // Jangan log plaintext atau ciphertext; kemungkinan APP_SECRET berubah setelah pemulihan.
      logger.warn("Gagal mendekripsi API key gateway tersimpan", { error });
      decryptedKey = null;
    }
  }

  return {
    name: stored.name,
    baseUrl: stored.baseUrl,
    apiKey: decryptedKey,
    hasApiKey,
    apiKeyLast4: maskApiKeyLast4(decryptedKey),
    structuredOutput: stored.structuredOutput,
  };
}

export function toPublicGatewaySettings(
  config: GatewayRuntimeConfig
): PublicGatewaySettings {
  return {
    name: config.name,
    baseUrl: config.baseUrl,
    hasApiKey: config.hasApiKey,
    apiKeyLast4: config.apiKeyLast4,
    structuredOutput: config.structuredOutput,
  };
}

export function getGeneralSettings(db: AppDatabase): GeneralSettings {
  const raw = readRawSetting(db, SETTINGS_KEYS.general);
  const parsed = storedGeneralSchema.safeParse(raw);
  if (!parsed.success) {
    return { ...DEFAULT_GENERAL_SETTINGS };
  }
  return parsed.data;
}

export function getDefaultModelId(db: AppDatabase): string | null {
  const raw = readRawSetting(db, SETTINGS_KEYS.defaultModelId);
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

export function getPublicSettings(db: AppDatabase): SettingsResponse {
  return {
    gateway: toPublicGatewaySettings(getGatewayConfig(db)),
    general: getGeneralSettings(db),
    defaultModelId: getDefaultModelId(db),
  };
}

/**
 * Mengosongkan cache daftar model dengan aman.
 * Bila tabel models_cache kosong atau belum tersedia, operasi tetap berhasil tanpa error.
 */
export function clearModelsCache(db: AppDatabase): number {
  try {
    const result = db.delete(modelsCache).run();
    return Number(result.changes ?? 0);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("no such table")) {
      return 0;
    }
    logger.warn("Gagal mengosongkan cache model", { error });
    return 0;
  }
}

export function updateSettings(
  db: AppDatabase,
  input: ParsedUpdateSettings,
  now: Date = new Date()
): { settings: SettingsResponse; gatewayChanged: boolean } {
  const nowIso = now.toISOString();
  let gatewayChanged = false;

  db.transaction(
    (tx) => {
      const hasGatewayPatch =
        input.gateway !== undefined ||
        input.apiKey !== undefined ||
        input.clearApiKey === true;

      if (hasGatewayPatch) {
        const current = getStoredGatewaySettings(tx as unknown as AppDatabase);
        const nextName =
          input.gateway?.name !== undefined ? input.gateway.name : current.name;
        const nextBaseUrl =
          input.gateway?.baseUrl !== undefined
            ? input.gateway.baseUrl
            : current.baseUrl;

        const baseUrlChanged = nextBaseUrl !== current.baseUrl;
        let nextApiKeyEnc = current.apiKeyEnc;
        let apiKeyChanged = false;

        if (input.clearApiKey === true) {
          if (current.apiKeyEnc !== null) {
            nextApiKeyEnc = null;
            apiKeyChanged = true;
          }
        } else if (input.apiKey !== undefined && input.apiKey.trim().length > 0) {
          nextApiKeyEnc = encryptSecret(input.apiKey.trim());
          apiKeyChanged = true;
        }

        const nextGateway: StoredGatewaySettings = {
          name: nextName,
          baseUrl: nextBaseUrl,
          apiKeyEnc: nextApiKeyEnc,
          structuredOutput: baseUrlChanged ? "unknown" : current.structuredOutput,
        };

        upsertRawSetting(
          tx as unknown as AppDatabase,
          SETTINGS_KEYS.gateway,
          nextGateway,
          nowIso
        );

        gatewayChanged = baseUrlChanged || apiKeyChanged;
      }

      if (input.general !== undefined) {
        const currentGeneral = getGeneralSettings(tx as unknown as AppDatabase);
        const nextGeneral: GeneralSettings = {
          ...currentGeneral,
          ...input.general,
        };
        upsertRawSetting(
          tx as unknown as AppDatabase,
          SETTINGS_KEYS.general,
          nextGeneral,
          nowIso
        );
      }

      if (input.defaultModelId !== undefined) {
        const normalizedModel =
          input.defaultModelId && input.defaultModelId.trim().length > 0
            ? input.defaultModelId.trim()
            : null;
        upsertRawSetting(
          tx as unknown as AppDatabase,
          SETTINGS_KEYS.defaultModelId,
          normalizedModel,
          nowIso
        );
      }

      if (gatewayChanged) {
        clearModelsCache(tx as unknown as AppDatabase);
      }
    },
    { behavior: "immediate" }
  );

  return {
    settings: getPublicSettings(db),
    gatewayChanged,
  };
}

/**
 * Menyimpan hasil deteksi mode structured output gateway tanpa mengosongkan
 * cache model atau menyentuh API key terenkripsi.
 */
export function updateGatewayStructuredOutput(
  db: AppDatabase,
  mode: StructuredOutputMode,
  now: Date = new Date()
): void {
  const nowIso = now.toISOString();
  db.transaction(
    (tx) => {
      const current = getStoredGatewaySettings(tx as unknown as AppDatabase);
      if (current.structuredOutput === mode) {
        return;
      }
      const next: StoredGatewaySettings = {
        ...current,
        structuredOutput: mode,
      };
      upsertRawSetting(
        tx as unknown as AppDatabase,
        SETTINGS_KEYS.gateway,
        next,
        nowIso
      );
    },
    { behavior: "immediate" }
  );
}

