import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  generateText,
  NoObjectGeneratedError,
  Output,
  streamText,
  UnsupportedFunctionalityError,
  type LanguageModelUsage,
  type ModelMessage,
} from "ai";
import type { z } from "zod";
import { logger } from "@/lib/logger";
import type { AppDatabase } from "@/server/db/client";
import {
  getGatewayConfig,
  redactSecretValue,
  updateGatewayStructuredOutput,
  type GatewayRuntimeConfig,
} from "@/server/db/settings";
import type { StructuredOutputMode } from "@/types/settings";
import {
  estimateMessagesTokens,
  estimateTextTokens,
  type RunUsageTotals,
} from "./runs";
import {
  AiGatewayError,
  buildJsonRepairPrompt,
  buildPromptedJsonSystemInstruction,
  isAbortLikeError,
  parseAndValidateAiJson,
  RunAbortedError,
} from "./schemas";

export const DEFAULT_GATEWAY_TIMEOUT_MS = 120_000;
export const MAX_JSON_REPAIR_ATTEMPTS = 2;
const PROVIDER_NAME = "rencanaku";

export interface GatewayCallOptions {
  db: AppDatabase;
  modelId: string;
  system?: string;
  messages: ModelMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  /** Override opsional untuk tes tanpa memodifikasi DB terlebih dahulu. */
  configOverride?: GatewayRuntimeConfig;
}

export interface GatewayTextResult {
  text: string;
  finishReason: string;
  truncated: boolean;
  usage: RunUsageTotals;
}

export interface GatewayStreamResult extends GatewayTextResult {
  chunkCount: number;
}

export interface GatewayStructuredResult<T> {
  data: T;
  rawText: string;
  modeUsed: Exclude<StructuredOutputMode, "unknown">;
  attempts: number;
  truncated: boolean;
  usage: RunUsageTotals;
}

export interface UsageAccumulator {
  tokensIn: number;
  tokensOut: number;
  estimated: boolean;
}

function createUsageAccumulator(): UsageAccumulator {
  return { tokensIn: 0, tokensOut: 0, estimated: false };
}

function addCallUsage(
  acc: UsageAccumulator,
  gatewayUsage: LanguageModelUsage | undefined,
  system: string | undefined,
  messages: ReadonlyArray<{ role: string; content: unknown }>,
  outputText: string
): void {
  const inputTokens = gatewayUsage?.inputTokens;
  const outputTokens = gatewayUsage?.outputTokens;
  const hasRealInput =
    typeof inputTokens === "number" && Number.isFinite(inputTokens);
  const hasRealOutput =
    typeof outputTokens === "number" && Number.isFinite(outputTokens);

  if (hasRealInput && hasRealOutput) {
    acc.tokensIn += Math.max(0, Math.round(inputTokens));
    acc.tokensOut += Math.max(0, Math.round(outputTokens));
    return;
  }

  acc.estimated = true;
  acc.tokensIn += hasRealInput
    ? Math.max(0, Math.round(inputTokens))
    : estimateMessagesTokens(system, messages);
  acc.tokensOut += hasRealOutput
    ? Math.max(0, Math.round(outputTokens))
    : estimateTextTokens(outputText);
}

function requireConfiguredGateway(
  db: AppDatabase,
  override?: GatewayRuntimeConfig
): GatewayRuntimeConfig {
  const config = override ?? getGatewayConfig(db);
  if (!config.baseUrl || !config.baseUrl.trim()) {
    throw new AiGatewayError(
      "GATEWAY_NOT_CONFIGURED",
      "Gateway AI belum diatur. Buka Pengaturan untuk mengisi Base URL dan API key.",
      409
    );
  }
  return config;
}

function createAbortBundle(
  externalSignal?: AbortSignal,
  timeoutMs: number = DEFAULT_GATEWAY_TIMEOUT_MS
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Gateway request timeout"));
  }, timeoutMs);

  const onExternalAbort = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(externalSignal?.reason);
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup() {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

function extractSafeErrorDetail(error: unknown, apiKey: string | null): string {
  if (APICallError.isInstance(error)) {
    const body = typeof error.responseBody === "string" ? error.responseBody : "";
    if (body) {
      try {
        const parsed = JSON.parse(body) as unknown;
        if (parsed && typeof parsed === "object") {
          const rec = parsed as Record<string, unknown>;
          const errObj = rec.error;
          if (errObj && typeof errObj === "object") {
            const msg = (errObj as Record<string, unknown>).message;
            if (typeof msg === "string" && msg.trim()) {
              return redactSecretValue(msg.trim().slice(0, 180), apiKey);
            }
          }
          if (typeof rec.message === "string" && rec.message.trim()) {
            return redactSecretValue(rec.message.trim().slice(0, 180), apiKey);
          }
        }
      } catch {
        // Bukan JSON; jatuh ke pesan error generik.
      }
    }
    return redactSecretValue(error.message.slice(0, 180), apiKey);
  }
  if (error instanceof Error) {
    return redactSecretValue(error.message.slice(0, 180), apiKey);
  }
  return "";
}

function isStructuredOutputUnsupportedError(error: unknown): boolean {
  if (UnsupportedFunctionalityError.isInstance(error)) {
    return true;
  }
  if (!APICallError.isInstance(error)) {
    return false;
  }
  const status = error.statusCode;
  if (status !== 400 && status !== 422 && status !== 501) {
    return false;
  }
  const combined = `${error.message} ${error.responseBody ?? ""}`.toLowerCase();
  return (
    combined.includes("response_format") ||
    combined.includes("json_schema") ||
    combined.includes("structured") ||
    combined.includes("schema") ||
    combined.includes("not supported") ||
    combined.includes("unsupported")
  );
}

function normalizeGatewayError(
  error: unknown,
  options: {
    apiKey: string | null;
    timedOut: boolean;
    externalAborted: boolean;
    timeoutMs: number;
  }
): AiGatewayError | RunAbortedError {
  if (error instanceof AiGatewayError || error instanceof RunAbortedError) {
    return error;
  }

  if (options.externalAborted) {
    return new RunAbortedError("Permintaan ke gateway dibatalkan.");
  }

  if (options.timedOut) {
    const seconds = Math.max(1, Math.round(options.timeoutMs / 1000));
    return new AiGatewayError(
      "GATEWAY_ERROR",
      `Timeout: gateway tidak merespons dalam ${seconds} detik.`,
      502,
      { cause: error }
    );
  }

  if (isAbortLikeError(error)) {
    return new RunAbortedError("Permintaan ke gateway dibatalkan.");
  }

  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401 || status === 403) {
      return new AiGatewayError(
        "GATEWAY_ERROR",
        `Akses ditolak (${status}). Periksa kembali API key gateway.`,
        502,
        { cause: error }
      );
    }
    if (status === 404) {
      return new AiGatewayError(
        "GATEWAY_ERROR",
        "Endpoint chat gateway tidak ditemukan (404). Pastikan Base URL berakhiran /v1.",
        502,
        { cause: error }
      );
    }
    const detail = extractSafeErrorDetail(error, options.apiKey);
    return new AiGatewayError(
      "GATEWAY_ERROR",
      detail
        ? `Gateway mengembalikan error (${status ?? "unknown"}): ${detail}`
        : `Gateway mengembalikan error HTTP ${status ?? "unknown"}.`,
      502,
      { cause: error, causeDetail: detail }
    );
  }

  const detail = extractSafeErrorDetail(error, options.apiKey);
  return new AiGatewayError(
    "GATEWAY_ERROR",
    detail
      ? `Gagal menghubungi gateway: ${detail}`
      : "Gagal menghubungi gateway AI. Periksa Base URL dan koneksi.",
    502,
    { cause: error, causeDetail: detail }
  );
}

/**
 * Membuat instance provider OpenAI-compatible menggunakan API key terdekripsi
 * yang hanya boleh digunakan di server.
 */
export function createGatewayModel(
  config: GatewayRuntimeConfig,
  modelId: string,
  options: {
    supportsStructuredOutputs: boolean;
    headers?: Record<string, string>;
    fetch?: typeof fetch;
  }
) {
  const provider = createOpenAICompatible({
    name: PROVIDER_NAME,
    baseURL: config.baseUrl,
    apiKey: config.apiKey ?? undefined,
    headers: options.headers,
    fetch: options.fetch,
    includeUsage: true,
    supportsStructuredOutputs: options.supportsStructuredOutputs,
  });

  return provider.chatModel(modelId);
}

function persistStructuredMode(
  db: AppDatabase,
  config: GatewayRuntimeConfig,
  mode: Exclude<StructuredOutputMode, "unknown">,
  hasOverride: boolean
): void {
  if (hasOverride || config.structuredOutput === mode) {
    return;
  }
  updateGatewayStructuredOutput(db, mode);
  config.structuredOutput = mode;
}

/**
 * Panggilan teks non-streaming ke gateway OpenAI-compatible.
 */
export async function generateTextFromGateway(
  options: GatewayCallOptions
): Promise<GatewayTextResult> {
  const config = requireConfiguredGateway(options.db, options.configOverride);
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATEWAY_TIMEOUT_MS;
  const bundle = createAbortBundle(options.abortSignal, timeoutMs);
  const usageAcc = createUsageAccumulator();

  try {
    const model = createGatewayModel(config, options.modelId, {
      supportsStructuredOutputs: false,
      headers: options.headers,
      fetch: options.fetch,
    });

    const result = await generateText({
      model,
      system: options.system,
      messages: options.messages,
      temperature: options.temperature,
      maxOutputTokens: options.maxOutputTokens,
      abortSignal: bundle.signal,
      maxRetries: 0,
    });

    addCallUsage(
      usageAcc,
      result.usage,
      options.system,
      options.messages,
      result.text
    );

    const finishReason = result.finishReason;
    return {
      text: result.text,
      finishReason,
      truncated: finishReason === "length",
      usage: usageAcc,
    };
  } catch (error) {
    throw normalizeGatewayError(error, {
      apiKey: config.apiKey,
      timedOut: bundle.didTimeout(),
      externalAborted: Boolean(options.abortSignal?.aborted),
      timeoutMs,
    });
  } finally {
    bundle.cleanup();
  }
}

/**
 * Panggilan teks streaming ke gateway dengan propagasi AbortSignal hingga ke
 * permintaan HTTP dan deteksi `finish_reason === "length"`.
 */
export async function streamTextFromGateway(
  options: GatewayCallOptions & {
    onDelta: (text: string) => void | Promise<void>;
  }
): Promise<GatewayStreamResult> {
  const config = requireConfiguredGateway(options.db, options.configOverride);
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATEWAY_TIMEOUT_MS;
  const bundle = createAbortBundle(options.abortSignal, timeoutMs);
  const usageAcc = createUsageAccumulator();

  let fullText = "";
  let chunkCount = 0;
  let finishReason = "unknown";
  let gatewayUsage: LanguageModelUsage | undefined;

  try {
    const model = createGatewayModel(config, options.modelId, {
      supportsStructuredOutputs: false,
      headers: options.headers,
      fetch: options.fetch,
    });

    const result = streamText({
      model,
      system: options.system,
      messages: options.messages,
      temperature: options.temperature,
      maxOutputTokens: options.maxOutputTokens,
      abortSignal: bundle.signal,
      maxRetries: 0,
    });

    for await (const part of result.fullStream) {
      if (options.abortSignal?.aborted) {
        throw new RunAbortedError("Permintaan ke gateway dibatalkan.");
      }

      if (part.type === "text-delta") {
        if (part.text.length > 0) {
          fullText += part.text;
          chunkCount += 1;
          await options.onDelta(part.text);
        }
      } else if (part.type === "finish") {
        finishReason = part.finishReason;
        gatewayUsage = part.totalUsage;
      } else if (part.type === "abort") {
        throw new RunAbortedError("Permintaan ke gateway dibatalkan.");
      } else if (part.type === "error") {
        throw part.error;
      }
    }

    if (options.abortSignal?.aborted) {
      throw new RunAbortedError("Permintaan ke gateway dibatalkan.");
    }

    addCallUsage(
      usageAcc,
      gatewayUsage,
      options.system,
      options.messages,
      fullText
    );

    return {
      text: fullText,
      finishReason,
      truncated: finishReason === "length",
      chunkCount,
      usage: usageAcc,
    };
  } catch (error) {
    throw normalizeGatewayError(error, {
      apiKey: config.apiKey,
      timedOut: bundle.didTimeout(),
      externalAborted: Boolean(options.abortSignal?.aborted),
      timeoutMs,
    });
  } finally {
    bundle.cleanup();
  }
}

/**
 * Meminta keluaran JSON terstruktur yang divalidasi dengan skema zod:
 * 1. Bila mode gateway `native` atau `unknown`, coba mode bawaan terlebih dahulu.
 * 2. Bila gateway tidak mendukung `json_schema` atau gagal mem-parse output native,
 *    simpan `structuredOutput: "prompted"` di `settings.gateway` dan lanjutkan dengan
 *    instruksi "keluarkan hanya JSON".
 * 3. Ekstraksi objek JSON seimbang pertama (buang pagar kode) + validasi zod.
 * 4. Maksimal 2 percobaan perbaikan dengan pesan galat zod; bila tetap gagal,
 *    lempar `AiGatewayError("OUTPUT_INCOMPLETE", ..., 502)`.
 */
export async function generateStructuredFromGateway<T>(
  options: GatewayCallOptions & {
    schema: z.ZodType<T>;
    maxRepairAttempts?: number;
  }
): Promise<GatewayStructuredResult<T>> {
  const hasOverride = options.configOverride !== undefined;
  const config = requireConfiguredGateway(options.db, options.configOverride);
  const maxRepairs = Math.max(
    0,
    options.maxRepairAttempts ?? MAX_JSON_REPAIR_ATTEMPTS
  );
  const maxTotalAttempts = 1 + maxRepairs;
  const timeoutMs = options.timeoutMs ?? DEFAULT_GATEWAY_TIMEOUT_MS;
  const usageAcc = createUsageAccumulator();

  let attemptsUsed = 0;
  let lastErrorMessage = "Keluaran AI tidak valid.";
  let lastRawText = "";
  let lastTruncated = false;

  const shouldTryNative =
    config.structuredOutput === "native" ||
    config.structuredOutput === "unknown";

  if (shouldTryNative) {
    const bundle = createAbortBundle(options.abortSignal, timeoutMs);
    try {
      const model = createGatewayModel(config, options.modelId, {
        supportsStructuredOutputs: true,
        headers: options.headers,
        fetch: options.fetch,
      });

      attemptsUsed += 1;
      const result = await generateText({
        model,
        system: options.system,
        messages: options.messages,
        temperature: options.temperature,
        maxOutputTokens: options.maxOutputTokens,
        abortSignal: bundle.signal,
        maxRetries: 0,
        output: Output.object({ schema: options.schema }),
        providerOptions: {
          [PROVIDER_NAME]: {
            strictJsonSchema: false,
          },
        },
      });

      addCallUsage(
        usageAcc,
        result.usage,
        options.system,
        options.messages,
        result.text
      );

      persistStructuredMode(options.db, config, "native", hasOverride);
      return {
        data: result.output,
        rawText: result.text,
        modeUsed: "native",
        attempts: attemptsUsed,
        truncated: result.finishReason === "length",
        usage: usageAcc,
      };
    } catch (error) {
      if (options.abortSignal?.aborted || isAbortLikeError(error)) {
        throw normalizeGatewayError(error, {
          apiKey: config.apiKey,
          timedOut: bundle.didTimeout(),
          externalAborted: Boolean(options.abortSignal?.aborted),
          timeoutMs,
        });
      }

      if (isStructuredOutputUnsupportedError(error)) {
        // Gateway menolak response_format json_schema -> simpan prompted & mulai ulang hitungan.
        persistStructuredMode(options.db, config, "prompted", hasOverride);
        attemptsUsed = 0;
        logger.info("Gateway tidak mendukung structured output bawaan; beralih ke mode prompted", {
          modelId: options.modelId,
        });
      } else if (NoObjectGeneratedError.isInstance(error)) {
        // Respons datang tapi gagal validasi bawaan (mis. berpagar kode atau field hilang).
        const rawText = error.text ?? "";
        lastRawText = rawText;
        lastTruncated = error.finishReason === "length";
        addCallUsage(
          usageAcc,
          error.usage,
          options.system,
          options.messages,
          rawText
        );

        persistStructuredMode(options.db, config, "prompted", hasOverride);

        const salvaged = parseAndValidateAiJson(rawText, options.schema);
        if (salvaged.ok) {
          return {
            data: salvaged.data,
            rawText,
            modeUsed: "prompted",
            attempts: attemptsUsed,
            truncated: lastTruncated,
            usage: usageAcc,
          };
        }

        lastErrorMessage = salvaged.errorMessage;
        logger.info("Keluaran structured native tidak valid; lanjut perbaikan otomatis", {
          modelId: options.modelId,
          stage: salvaged.stage,
          truncated: lastTruncated,
        });
      } else {
        throw normalizeGatewayError(error, {
          apiKey: config.apiKey,
          timedOut: bundle.didTimeout(),
          externalAborted: Boolean(options.abortSignal?.aborted),
          timeoutMs,
        });
      }
    } finally {
      bundle.cleanup();
    }
  }

  // Mode prompted dengan ekstraksi JSON seimbang & perbaikan otomatis hingga 2 kali.
  const promptedSystem = buildPromptedJsonSystemInstruction(
    options.system,
    options.schema
  );
  const conversation: ModelMessage[] = [...options.messages];

  if (attemptsUsed > 0) {
    conversation.push({ role: "assistant", content: lastRawText });
    conversation.push({
      role: "user",
      content: buildJsonRepairPrompt({
        errorMessage: lastErrorMessage,
        truncated: lastTruncated,
      }),
    });
  }

  while (attemptsUsed < maxTotalAttempts) {
    if (options.abortSignal?.aborted) {
      throw new RunAbortedError("Permintaan ke gateway dibatalkan.");
    }

    const bundle = createAbortBundle(options.abortSignal, timeoutMs);
    let text = "";
    let finishReason = "unknown";
    let callUsage: LanguageModelUsage | undefined;

    try {
      const model = createGatewayModel(config, options.modelId, {
        supportsStructuredOutputs: false,
        headers: options.headers,
        fetch: options.fetch,
      });

      attemptsUsed += 1;
      const result = await generateText({
        model,
        system: promptedSystem,
        messages: conversation,
        temperature: options.temperature,
        maxOutputTokens: options.maxOutputTokens,
        abortSignal: bundle.signal,
        maxRetries: 0,
      });

      text = result.text;
      finishReason = result.finishReason;
      callUsage = result.usage;
    } catch (error) {
      throw normalizeGatewayError(error, {
        apiKey: config.apiKey,
        timedOut: bundle.didTimeout(),
        externalAborted: Boolean(options.abortSignal?.aborted),
        timeoutMs,
      });
    } finally {
      bundle.cleanup();
    }

    addCallUsage(usageAcc, callUsage, promptedSystem, conversation, text);
    lastRawText = text;
    lastTruncated = finishReason === "length";

    const validated = parseAndValidateAiJson(text, options.schema);
    if (validated.ok) {
      return {
        data: validated.data,
        rawText: text,
        modeUsed: "prompted",
        attempts: attemptsUsed,
        truncated: lastTruncated,
        usage: usageAcc,
      };
    }

    lastErrorMessage = validated.errorMessage;
    logger.info("Validasi JSON AI gagal; mencoba perbaikan", {
      modelId: options.modelId,
      attempt: attemptsUsed,
      maxTotalAttempts,
      stage: validated.stage,
      truncated: lastTruncated,
    });

    if (attemptsUsed < maxTotalAttempts) {
      conversation.push({ role: "assistant", content: text });
      conversation.push({
        role: "user",
        content: buildJsonRepairPrompt({
          errorMessage: lastErrorMessage,
          truncated: lastTruncated,
        }),
      });
    }
  }

  throw new AiGatewayError(
    "OUTPUT_INCOMPLETE",
    "Keluaran AI tidak valid atau tidak lengkap setelah beberapa percobaan perbaikan.",
    502,
    { causeDetail: lastErrorMessage }
  );
}
