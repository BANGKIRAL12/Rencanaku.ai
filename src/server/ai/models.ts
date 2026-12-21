import {
  normalizeBaseUrl,
  redactSecretValue,
} from "@/server/db/settings";
import { MODEL_LIMITS } from "@/types/models";

export const FETCH_MODELS_TIMEOUT_MS = 10_000;

export interface ParsedGatewayModel {
  id: string;
  label: string;
  supportsImage: boolean;
}

export type FetchGatewayModelsResult =
  | { ok: true; models: ParsedGatewayModel[] }
  | {
      ok: false;
      status: 422 | 502;
      code: "VALIDATION" | "GATEWAY_ERROR";
      message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function arrayContainsImageToken(value: unknown, tokens: ReadonlySet<string>): boolean {
  if (!Array.isArray(value)) {
    return false;
  }
  return value.some((item) => {
    if (typeof item !== "string") {
      return false;
    }
    return tokens.has(item.trim().toLowerCase());
  });
}

const IMAGE_MODALITY_TOKENS = new Set([
  "image",
  "images",
  "vision",
]);

const IMAGE_CAPABILITY_TOKENS = new Set([
  "image",
  "images",
  "vision",
  "multimodal",
  "image_input",
  "image-input",
]);

function modalityStringSupportsImageInput(value: unknown): boolean {
  if (typeof value !== "string") {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  const arrowIndex = normalized.indexOf("->");
  if (arrowIndex === -1) {
    return false;
  }
  const inputPart = normalized.slice(0, arrowIndex);
  const tokens = inputPart
    .split(/[\s+,/|]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return tokens.some((token) => IMAGE_MODALITY_TOKENS.has(token));
}

function capabilitiesObjectSupportsImage(cap: Record<string, unknown>): boolean {
  if (
    cap.image === true ||
    cap.images === true ||
    cap.vision === true ||
    cap.supports_image === true ||
    cap.supportsImage === true ||
    cap.image_input === true ||
    cap.multimodal === true
  ) {
    return true;
  }

  if (arrayContainsImageToken(cap.input_modalities, IMAGE_MODALITY_TOKENS)) {
    return true;
  }
  if (arrayContainsImageToken(cap.inputModalities, IMAGE_MODALITY_TOKENS)) {
    return true;
  }
  if (arrayContainsImageToken(cap.modalities, IMAGE_MODALITY_TOKENS)) {
    return true;
  }
  if (isRecord(cap.modalities)) {
    if (arrayContainsImageToken(cap.modalities.input, IMAGE_MODALITY_TOKENS)) {
      return true;
    }
  }
  if (isRecord(cap.supports)) {
    if (cap.supports.image === true || cap.supports.vision === true) {
      return true;
    }
  }

  return false;
}

/**
 * Mendeteksi kemampuan input gambar dari metadata model gateway kompatibel OpenAI.
 * Mengembalikan `true` hanya bila metadata modalitas/kemampuan menyatakan input gambar;
 * jika tidak ada metadata atau tidak mendukung gambar, dianggap teks saja (`false`).
 */
export function parseModelSupportsImage(rawModel: Record<string, unknown>): boolean {
  if (
    rawModel.supports_image === true ||
    rawModel.supportsImage === true ||
    rawModel.vision === true
  ) {
    return true;
  }

  if (isRecord(rawModel.architecture)) {
    const arch = rawModel.architecture;
    if (arrayContainsImageToken(arch.input_modalities, IMAGE_MODALITY_TOKENS)) {
      return true;
    }
    if (arrayContainsImageToken(arch.inputModalities, IMAGE_MODALITY_TOKENS)) {
      return true;
    }
    if (modalityStringSupportsImageInput(arch.modality)) {
      return true;
    }
    if (isRecord(arch.modalities)) {
      if (arrayContainsImageToken(arch.modalities.input, IMAGE_MODALITY_TOKENS)) {
        return true;
      }
    }
  }

  if (arrayContainsImageToken(rawModel.input_modalities, IMAGE_MODALITY_TOKENS)) {
    return true;
  }
  if (arrayContainsImageToken(rawModel.inputModalities, IMAGE_MODALITY_TOKENS)) {
    return true;
  }

  if (Array.isArray(rawModel.modalities)) {
    if (arrayContainsImageToken(rawModel.modalities, IMAGE_MODALITY_TOKENS)) {
      return true;
    }
  } else if (isRecord(rawModel.modalities)) {
    if (arrayContainsImageToken(rawModel.modalities.input, IMAGE_MODALITY_TOKENS)) {
      return true;
    }
  }

  if (Array.isArray(rawModel.capabilities)) {
    if (arrayContainsImageToken(rawModel.capabilities, IMAGE_CAPABILITY_TOKENS)) {
      return true;
    }
  } else if (isRecord(rawModel.capabilities)) {
    if (capabilitiesObjectSupportsImage(rawModel.capabilities)) {
      return true;
    }
  }

  if (modalityStringSupportsImageInput(rawModel.modality)) {
    return true;
  }

  return false;
}

function extractModelLabel(rawModel: Record<string, unknown>, id: string): string {
  const candidates = [
    rawModel.name,
    rawModel.display_name,
    rawModel.displayName,
    rawModel.label,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const trimmed = candidate.trim();
      if (trimmed.length > 0) {
        return trimmed.slice(0, MODEL_LIMITS.labelMax);
      }
    }
  }
  return id.slice(0, MODEL_LIMITS.labelMax);
}

function extractModelsArray(payload: unknown): unknown[] | null {
  if (Array.isArray(payload)) {
    return payload;
  }
  if (isRecord(payload)) {
    if (Array.isArray(payload.data)) {
      return payload.data;
    }
    if (Array.isArray(payload.models)) {
      return payload.models;
    }
  }
  return null;
}

/**
 * Mengurai respons JSON dari `GET {base}/models` menjadi daftar model unik.
 * Mengembalikan `null` bila struktur respons bukan daftar model yang valid.
 */
export function parseGatewayModelsPayload(
  payload: unknown
): ParsedGatewayModel[] | null {
  const list = extractModelsArray(payload);
  if (!list) {
    return null;
  }

  const seen = new Set<string>();
  const parsed: ParsedGatewayModel[] = [];

  for (const entry of list) {
    if (!isRecord(entry) || typeof entry.id !== "string") {
      continue;
    }
    const id = entry.id.trim();
    if (!id || id.length > MODEL_LIMITS.idMax || seen.has(id)) {
      continue;
    }
    seen.add(id);
    parsed.push({
      id,
      label: extractModelLabel(entry, id),
      supportsImage: parseModelSupportsImage(entry),
    });
  }

  return parsed;
}

function buildHeaders(apiKey: string | null): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (apiKey && apiKey.trim().length > 0) {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }
  return headers;
}

function isTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  if (error.name === "TimeoutError" || error.name === "AbortError") {
    return true;
  }
  const cause = (error as Error & { cause?: unknown }).cause;
  if (cause instanceof Error) {
    return cause.name === "TimeoutError" || cause.name === "AbortError";
  }
  return false;
}

function formatHttpError(
  status: number
): { ok: false; status: 502; code: "GATEWAY_ERROR"; message: string } {
  if (status === 401 || status === 403) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: `Akses ditolak (${status}). Periksa kembali API key gateway.`,
    };
  }
  if (status === 404) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message:
        "Endpoint /models tidak ditemukan (404). Coba tambahkan /v1 di akhir Base URL.",
    };
  }
  return {
    ok: false,
    status: 502,
    code: "GATEWAY_ERROR",
    message: `Gateway mengembalikan status HTTP ${status} saat memuat daftar model.`,
  };
}

function mapNetworkError(
  error: unknown,
  timeoutMs: number,
  apiKey: string | null
): { ok: false; status: 502; code: "GATEWAY_ERROR"; message: string } {
  if (isTimeoutError(error)) {
    const seconds = Math.max(1, Math.round(timeoutMs / 1000));
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: `Timeout: gateway tidak merespons dalam ${seconds} detik saat memuat daftar model.`,
    };
  }

  const rawMessage = error instanceof Error ? error.message : "";
  const safeDetail = redactSecretValue(rawMessage, apiKey);
  if (/invalid url|failed to parse url/i.test(safeDetail)) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "URL gateway tidak valid. Gunakan awalan http:// atau https://.",
    };
  }

  return {
    ok: false,
    status: 502,
    code: "GATEWAY_ERROR",
    message:
      "Host tidak terjangkau saat memuat daftar model. Periksa Base URL dan koneksi gateway.",
  };
}

export async function fetchGatewayModels(input: {
  baseUrl: string;
  apiKey: string | null;
  timeoutMs?: number;
}): Promise<FetchGatewayModelsResult> {
  const normalized = normalizeBaseUrl(input.baseUrl);
  if (!normalized.ok) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: normalized.message,
    };
  }

  const timeoutMs = input.timeoutMs ?? FETCH_MODELS_TIMEOUT_MS;
  const targetUrl = `${normalized.value}/models`;

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: "GET",
      headers: buildHeaders(input.apiKey),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    return mapNetworkError(error, timeoutMs, input.apiKey);
  }

  if (!response.ok) {
    return formatHttpError(response.status);
  }

  let textBody: string;
  try {
    textBody = await response.text();
  } catch (error) {
    return mapNetworkError(error, timeoutMs, input.apiKey);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(textBody) as unknown;
  } catch {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons daftar model dari gateway bukan JSON yang valid.",
    };
  }

  const models = parseGatewayModelsPayload(parsedJson);
  if (models === null) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons gateway bukan daftar model JSON yang valid.",
    };
  }

  return { ok: true, models };
}
