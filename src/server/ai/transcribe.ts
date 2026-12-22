import { z } from "zod";
import { extractSpeechLanguageTag } from "@/lib/voice";
import { normalizeBaseUrl, redactSecretValue } from "@/server/db/settings";
import { VOICE_LIMITS } from "@/types/voice";

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  ".webm",
  ".ogg",
  ".opus",
  ".mp3",
  ".mp4",
  ".m4a",
  ".wav",
  ".flac",
]);

const ALLOWED_EXTRA_MIME_TYPES = new Set([
  "video/webm",
  "application/ogg",
  "video/mp4",
]);

const transcriptionResponseSchema = z.object({
  text: z.string(),
});

export type TranscribeAudioResult =
  | { ok: true; text: string; durationMs: number }
  | {
      ok: false;
      status: 415 | 422 | 501 | 502;
      code:
        | "UNSUPPORTED_MEDIA"
        | "VALIDATION"
        | "GATEWAY_NOT_CONFIGURED"
        | "GATEWAY_ERROR";
      message: string;
    };

function extractExtension(filename: string): string {
  const lower = filename.trim().toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot < 0) {
    return "";
  }
  return lower.slice(dot);
}

function sanitizeAudioFilename(filename: string, mimeType: string): string {
  const ext = extractExtension(filename);
  const safeExt = ALLOWED_AUDIO_EXTENSIONS.has(ext)
    ? ext
    : mimeType.includes("ogg")
      ? ".ogg"
      : mimeType.includes("mp4") || mimeType.includes("m4a")
        ? ".m4a"
        : mimeType.includes("wav")
          ? ".wav"
          : mimeType.includes("mpeg") || mimeType.includes("mp3")
            ? ".mp3"
            : mimeType.includes("flac")
              ? ".flac"
              : ".webm";
  return `audio${safeExt}`;
}

export function isSupportedAudioUpload(
  filename: string,
  mimeType: string
): boolean {
  const baseMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (baseMime.startsWith("audio/")) {
    return true;
  }
  if (ALLOWED_EXTRA_MIME_TYPES.has(baseMime)) {
    return true;
  }
  if (!baseMime || baseMime === "application/octet-stream") {
    return ALLOWED_AUDIO_EXTENSIONS.has(extractExtension(filename));
  }
  return false;
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "TimeoutError") {
    return true;
  }
  const cause = (error as Error & { cause?: unknown }).cause;
  return cause instanceof Error && cause.name === "TimeoutError";
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "AbortError") {
    return true;
  }
  const cause = (error as Error & { cause?: unknown }).cause;
  return cause instanceof Error && cause.name === "AbortError";
}

function combineSignals(
  timeoutMs: number,
  externalSignal?: AbortSignal
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) {
    return timeoutSignal;
  }
  if (typeof AbortSignal.any === "function") {
    return AbortSignal.any([externalSignal, timeoutSignal]);
  }
  return timeoutSignal;
}

function extractGatewayErrorDetail(
  rawText: string,
  apiKey: string | null
): string {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const errObj = record.error;
      if (errObj && typeof errObj === "object") {
        const message = (errObj as Record<string, unknown>).message;
        if (typeof message === "string" && message.trim().length > 0) {
          return redactSecretValue(message.trim().slice(0, 160), apiKey);
        }
      }
      if (typeof record.message === "string" && record.message.trim().length > 0) {
        return redactSecretValue(record.message.trim().slice(0, 160), apiKey);
      }
    }
  } catch {
    // Respons error bukan JSON.
  }
  return "";
}

/**
 * Meneruskan audio dari memori ke `{base}/audio/transcriptions` pada gateway
 * tanpa menyimpan rekaman ke disk server.
 */
export async function transcribeWithGateway(input: {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  speechLang: string;
  audioBytes: Uint8Array;
  filename: string;
  mimeType: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<TranscribeAudioResult> {
  if (!input.baseUrl.trim()) {
    return {
      ok: false,
      status: 422,
      code: "GATEWAY_NOT_CONFIGURED",
      message: "Gateway AI belum diatur di Pengaturan.",
    };
  }

  const normalized = normalizeBaseUrl(input.baseUrl);
  if (!normalized.ok) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: normalized.message,
    };
  }

  const trimmedModel = input.model.trim();
  if (!trimmedModel) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: "Model transkripsi belum diatur di Pengaturan.",
    };
  }

  if (input.audioBytes.byteLength === 0) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: "Berkas audio kosong.",
    };
  }

  if (input.audioBytes.byteLength > VOICE_LIMITS.maxAudioBytes) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: "Ukuran rekaman melebihi batas 25 MB.",
    };
  }

  if (!isSupportedAudioUpload(input.filename, input.mimeType)) {
    return {
      ok: false,
      status: 415,
      code: "UNSUPPORTED_MEDIA",
      message: "Format audio tidak didukung.",
    };
  }

  const baseMime = input.mimeType.split(";")[0]?.trim().toLowerCase() || "audio/webm";
  const safeFilename = sanitizeAudioFilename(input.filename, baseMime);

  const formData = new FormData();
  const copyBytes = new Uint8Array(input.audioBytes);
  formData.append(
    "file",
    new Blob([copyBytes], { type: baseMime }),
    safeFilename
  );
  formData.append("model", trimmedModel);

  const languageTag = extractSpeechLanguageTag(input.speechLang);
  if (languageTag) {
    formData.append("language", languageTag);
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (input.apiKey && input.apiKey.trim().length > 0) {
    headers.Authorization = `Bearer ${input.apiKey.trim()}`;
  }

  const timeoutMs = input.timeoutMs ?? VOICE_LIMITS.transcribeTimeoutMs;
  const targetUrl = `${normalized.value}/audio/transcriptions`;
  const startedAt = performance.now();

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: formData,
      signal: combineSignals(timeoutMs, input.signal),
      cache: "no-store",
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      const seconds = Math.max(1, Math.round(timeoutMs / 1000));
      return {
        ok: false,
        status: 502,
        code: "GATEWAY_ERROR",
        message: `Timeout: gateway tidak menyelesaikan transkripsi dalam ${seconds} detik.`,
      };
    }
    if (isAbortError(error)) {
      return {
        ok: false,
        status: 502,
        code: "GATEWAY_ERROR",
        message: "Permintaan transkripsi dibatalkan.",
      };
    }
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message:
        "Host gateway tidak terjangkau. Periksa Base URL dan pastikan gateway berjalan.",
    };
  }

  if (response.status === 404 || response.status === 501) {
    return {
      ok: false,
      status: 501,
      code: "GATEWAY_ERROR",
      message: "Gateway tidak mendukung transkripsi",
    };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: `Akses ditolak (${response.status}). Periksa kembali API key gateway.`,
    };
  }

  let bodyText: string;
  try {
    bodyText = await response.text();
  } catch {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Gagal membaca respons transkripsi dari gateway.",
    };
  }

  if (!response.ok) {
    const detail = extractGatewayErrorDetail(bodyText, input.apiKey);
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: detail
        ? `Gateway menolak transkripsi (${response.status}): ${detail}`
        : `Gateway mengembalikan status HTTP ${response.status}.`,
    };
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (contentType.includes("text/plain")) {
    const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
    return {
      ok: true,
      text: bodyText.trim(),
      durationMs,
    };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(bodyText) as unknown;
  } catch {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons transkripsi gateway bukan JSON yang valid.",
    };
  }

  const validated = transcriptionResponseSchema.safeParse(parsedJson);
  if (!validated.success) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons transkripsi gateway tidak memuat field text.",
    };
  }

  const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
  return {
    ok: true,
    text: validated.data.text.trim(),
    durationMs,
  };
}
