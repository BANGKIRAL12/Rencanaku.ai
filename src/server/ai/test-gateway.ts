import {
  normalizeBaseUrl,
  redactSecretValue,
} from "@/server/db/settings";

export const TEST_CONNECTION_TIMEOUT_MS = 10_000;
export const TEST_MODEL_TIMEOUT_MS = 15_000;

export type GatewayTestResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: 422 | 502;
      code: "VALIDATION" | "GATEWAY_ERROR";
      message: string;
    };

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

function extractModelCount(payload: unknown): number | null {
  if (Array.isArray(payload)) {
    return payload.length;
  }
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record.data)) {
      return record.data.length;
    }
    if (Array.isArray(record.models)) {
      return record.models.length;
    }
  }
  return null;
}

function formatHttpError(
  status: number,
  endpointLabel: string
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
      message: `Endpoint ${endpointLabel} tidak ditemukan (404). Coba tambahkan /v1 di akhir Base URL.`,
    };
  }
  return {
    ok: false,
    status: 502,
    code: "GATEWAY_ERROR",
    message: `Gateway mengembalikan status HTTP ${status}.`,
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
      message: `Timeout: gateway tidak merespons dalam ${seconds} detik.`,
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
      "Host tidak terjangkau. Periksa Base URL dan pastikan gateway sedang berjalan.",
  };
}

export async function testGatewayConnection(input: {
  baseUrl: string;
  apiKey: string | null;
  timeoutMs?: number;
}): Promise<GatewayTestResult<{ modelCount: number }>> {
  const normalized = normalizeBaseUrl(input.baseUrl);
  if (!normalized.ok) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: normalized.message,
    };
  }

  const timeoutMs = input.timeoutMs ?? TEST_CONNECTION_TIMEOUT_MS;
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
    return formatHttpError(response.status, "/models");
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
      message: "Respons gateway bukan JSON yang valid.",
    };
  }

  const modelCount = extractModelCount(parsedJson);
  if (modelCount === null) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons gateway bukan daftar model JSON yang valid.",
    };
  }

  return {
    ok: true,
    data: { modelCount },
  };
}

export async function testGatewayModel(input: {
  baseUrl: string;
  apiKey: string | null;
  modelId: string;
  timeoutMs?: number;
}): Promise<GatewayTestResult<{ latencyMs: number; modelId: string }>> {
  const normalized = normalizeBaseUrl(input.baseUrl);
  if (!normalized.ok) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: normalized.message,
    };
  }

  const trimmedModel = input.modelId.trim();
  if (!trimmedModel) {
    return {
      ok: false,
      status: 422,
      code: "VALIDATION",
      message: "ID model wajib diisi untuk pengujian.",
    };
  }

  const timeoutMs = input.timeoutMs ?? TEST_MODEL_TIMEOUT_MS;
  const targetUrl = `${normalized.value}/chat/completions`;
  const startedAt = performance.now();

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method: "POST",
      headers: {
        ...buildHeaders(input.apiKey),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: trimmedModel,
        messages: [{ role: "user", content: "Balas singkat: OK" }],
        max_tokens: 5,
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    return mapNetworkError(error, timeoutMs, input.apiKey);
  }

  if (!response.ok) {
    return formatHttpError(response.status, "/chat/completions");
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
      message: "Respons tes model bukan JSON yang valid.",
    };
  }

  if (!parsedJson || typeof parsedJson !== "object") {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons tes model tidak valid.",
    };
  }

  const record = parsedJson as Record<string, unknown>;
  if (record.error && typeof record.error === "object") {
    const errObj = record.error as Record<string, unknown>;
    const errMsg =
      typeof errObj.message === "string" ? errObj.message.slice(0, 160) : "";
    const safeMsg = redactSecretValue(errMsg, input.apiKey);
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: safeMsg
        ? `Gateway menolak permintaan model: ${safeMsg}`
        : "Gateway menolak permintaan tes model.",
    };
  }

  if (!Array.isArray(record.choices) || record.choices.length === 0) {
    return {
      ok: false,
      status: 502,
      code: "GATEWAY_ERROR",
      message: "Respons tes model tidak memuat hasil chat.",
    };
  }

  const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
  return {
    ok: true,
    data: {
      latencyMs,
      modelId: trimmedModel,
    },
  };
}
