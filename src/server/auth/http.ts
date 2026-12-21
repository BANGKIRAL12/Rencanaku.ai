import { NextResponse } from "next/server";
import { isLoopbackAddress } from "./rate-limit";

export type ApiErrorCode =
  | "UNAUTHENTICATED"
  | "INVALID_CREDENTIALS"
  | "FORBIDDEN_ORIGIN"
  | "NOT_FOUND"
  | "ALREADY_CONFIGURED"
  | "RUN_IN_PROGRESS"
  | "GATEWAY_NOT_CONFIGURED"
  | "CONFLICT"
  | "UNSUPPORTED_MEDIA"
  | "VALIDATION"
  | "MODEL_UNSUPPORTED_INPUT"
  | "RATE_LIMITED"
  | "GATEWAY_ERROR"
  | "OUTPUT_INCOMPLETE"
  | "INTERNAL";

export interface ApiErrorOptions {
  fieldErrors?: Record<string, string[]>;
  retryAfterSeconds?: number;
  headers?: HeadersInit;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function apiError(
  code: ApiErrorCode,
  message: string,
  status: number,
  options?: ApiErrorOptions
): NextResponse {
  const headers = new Headers(options?.headers);
  if (typeof options?.retryAfterSeconds === "number") {
    headers.set("Retry-After", String(Math.max(1, Math.ceil(options.retryAfterSeconds))));
  }

  const errorBody: {
    code: ApiErrorCode;
    message: string;
    fieldErrors?: Record<string, string[]>;
    retryAfterSeconds?: number;
  } = { code, message };

  if (options?.fieldErrors && Object.keys(options.fieldErrors).length > 0) {
    errorBody.fieldErrors = options.fieldErrors;
  }

  if (typeof options?.retryAfterSeconds === "number") {
    errorBody.retryAfterSeconds = Math.max(
      1,
      Math.ceil(options.retryAfterSeconds)
    );
  }

  return NextResponse.json({ error: errorBody }, { status, headers });
}

export function isMutatingMethod(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

export function isHttpsRequest(
  request: Request,
  socketIp?: string | null
): boolean {
  try {
    if (new URL(request.url).protocol === "https:") {
      return true;
    }
  } catch {
    // Abaikan URL tidak lengkap dan lanjut periksa header proxy loopback.
  }

  const fromLoopback =
    socketIp !== undefined
      ? isLoopbackAddress(socketIp)
      : isLoopbackAddress(process.env.APP_HOST?.trim() || "127.0.0.1");

  if (fromLoopback) {
    const forwardedProto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto === "https") {
      return true;
    }
  }

  return false;
}

function getAllowedHosts(request: Request): Set<string> {
  const allowed = new Set<string>();

  const hostHeader = request.headers.get("host")?.trim().toLowerCase();
  if (hostHeader) {
    allowed.add(hostHeader);
  }

  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedHost) {
    allowed.add(forwardedHost);
  }

  if (allowed.size === 0) {
    try {
      const urlHost = new URL(request.url).host.toLowerCase();
      if (urlHost) {
        allowed.add(urlHost);
      }
    } catch {
      // Tidak ada host yang valid.
    }
  }

  return allowed;
}

export function isOriginAllowed(request: Request): boolean {
  if (!isMutatingMethod(request.method)) {
    return true;
  }

  const allowedHosts = getAllowedHosts(request);
  const originHeader = request.headers.get("origin");

  if (originHeader !== null) {
    const trimmed = originHeader.trim();
    if (!trimmed || trimmed === "null") {
      return false;
    }
    try {
      const originHost = new URL(trimmed).host.toLowerCase();
      return allowedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") {
    return false;
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader !== null) {
    try {
      const refererHost = new URL(refererHeader.trim()).host.toLowerCase();
      return allowedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  return true;
}

export function verifyOrigin(
  request: Request
): { ok: true } | { ok: false; response: NextResponse } {
  if (isOriginAllowed(request)) {
    return { ok: true };
  }

  return {
    ok: false,
    response: apiError(
      "FORBIDDEN_ORIGIN",
      "Permintaan ditolak karena asal permintaan tidak cocok.",
      403
    ),
  };
}

export function extractZodFieldErrors(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>
): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_";
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);
  }
  return fieldErrors;
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data: unknown = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: apiError("VALIDATION", "Format JSON tidak valid.", 422),
    };
  }
}

export function mergeSetCookieHeaders(from: Headers, to: NextResponse): void {
  const getSetCookie = (from as Headers & { getSetCookie?: () => string[] })
    .getSetCookie;
  if (typeof getSetCookie === "function") {
    for (const cookie of getSetCookie.call(from)) {
      to.headers.append("set-cookie", cookie);
    }
    return;
  }
  const single = from.get("set-cookie");
  if (single) {
    to.headers.append("set-cookie", single);
  }
}

export { sanitizeNextPath } from "@/lib/auth-redirect";
