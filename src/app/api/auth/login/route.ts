import { NextResponse } from "next/server";
import { z } from "zod";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import { logger } from "@/lib/logger";
import { getDb } from "@/server/db/client";
import {
  apiError,
  extractZodFieldErrors,
  isHttpsRequest,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { verifyPassword } from "@/server/auth/password";
import {
  checkLoginRateLimit,
  formatRemainingLockTime,
  getClientIp,
  recordLoginAttempt,
} from "@/server/auth/rate-limit";
import {
  establishSession,
  getAuthState,
  getSessionFromRequest,
} from "@/server/auth/session";

export const dynamic = "force-dynamic";

const loginSchema = z.object({
  password: z
    .string({ error: "Password wajib diisi." })
    .min(1, "Password wajib diisi.")
    .max(256, "Password maksimal 256 karakter."),
  next: z.string().optional(),
});

const GENERIC_INVALID_MESSAGE = "Password salah.";

export async function POST(request: Request): Promise<NextResponse> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = loginSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Password wajib diisi.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const clientIp = getClientIp(request);
    const rateLimit = checkLoginRateLimit(db, clientIp);

    if (!rateLimit.allowed) {
      const remainingText = formatRemainingLockTime(rateLimit.retryAfterSeconds);
      const message =
        rateLimit.scope === "global"
          ? `Akses masuk dikunci sementara. Coba lagi dalam ${remainingText}.`
          : `Terlalu banyak percobaan gagal. Coba lagi dalam ${remainingText}.`;

      return apiError("RATE_LIMITED", message, 429, {
        retryAfterSeconds: rateLimit.retryAfterSeconds,
      });
    }

    const authState = getAuthState(db);
    if (
      !authState.configured ||
      !authState.passwordHash ||
      authState.sessionEpoch === null
    ) {
      recordLoginAttempt(db, clientIp, false);
      return apiError("INVALID_CREDENTIALS", GENERIC_INVALID_MESSAGE, 401);
    }

    const valid = await verifyPassword(
      authState.passwordHash,
      parsed.data.password
    );
    recordLoginAttempt(db, clientIp, valid);

    if (!valid) {
      return apiError("INVALID_CREDENTIALS", GENERIC_INVALID_MESSAGE, 401);
    }

    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const session = await getSessionFromRequest(request, responseHeaders, {
      secure: isHttpsRequest(request),
    });
    await establishSession(session, authState.sessionEpoch);

    const safeNext = sanitizeNextPath(parsed.data.next);
    return NextResponse.json(
      { ok: true, next: safeNext },
      { status: 200, headers: responseHeaders }
    );
  } catch (error) {
    logger.error("Gagal memproses permintaan login", { error });
    return apiError("INTERNAL", "Terjadi kesalahan saat masuk.", 500);
  }
}
