import { NextResponse } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { getDb } from "@/server/db/client";
import { auth } from "@/server/db/schema";
import {
  apiError,
  extractZodFieldErrors,
  isHttpsRequest,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { hashPassword, PASSWORD_MIN_LENGTH } from "@/server/auth/password";
import { establishSession, getSessionFromRequest } from "@/server/auth/session";

export const dynamic = "force-dynamic";

const setupSchema = z
  .object({
    password: z
      .string({ error: "Password wajib diisi." })
      .min(
        PASSWORD_MIN_LENGTH,
        `Password minimal ${PASSWORD_MIN_LENGTH} karakter.`
      )
      .max(256, "Password maksimal 256 karakter."),
    confirm: z.string({ error: "Konfirmasi password wajib diisi." }),
  })
  .refine((data) => data.password === data.confirm, {
    message: "Konfirmasi password tidak sama.",
    path: ["confirm"],
  });

function isSqliteUniqueError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  const code = typeof err.code === "string" ? err.code : err.cause?.code;
  return (
    code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
    code === "SQLITE_CONSTRAINT_UNIQUE" ||
    code === "SQLITE_CONSTRAINT"
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = setupSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data pembuatan password tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const passwordHash = await hashPassword(parsed.data.password);
    const nowIso = new Date().toISOString();

    let alreadyConfigured = false;
    try {
      db.transaction(
        (tx) => {
          const existing = tx.select({ id: auth.id }).from(auth).get();
          if (existing) {
            alreadyConfigured = true;
            return;
          }
          tx.insert(auth)
            .values({
              id: 1,
              password_hash: passwordHash,
              session_epoch: 1,
              created_at: nowIso,
              updated_at: nowIso,
            })
            .run();
        },
        { behavior: "immediate" }
      );
    } catch (error) {
      if (isSqliteUniqueError(error)) {
        alreadyConfigured = true;
      } else {
        throw error;
      }
    }

    if (alreadyConfigured) {
      return apiError(
        "ALREADY_CONFIGURED",
        "Password sudah dibuat. Silakan masuk.",
        409
      );
    }

    const responseHeaders = new Headers({ "Cache-Control": "no-store" });
    const session = await getSessionFromRequest(request, responseHeaders, {
      secure: isHttpsRequest(request),
    });
    await establishSession(session, 1);

    logger.info("Password awal berhasil dikonfigurasi");
    return NextResponse.json(
      { ok: true },
      { status: 201, headers: responseHeaders }
    );
  } catch (error) {
    logger.error("Gagal membuat password awal", { error });
    return apiError("INTERNAL", "Terjadi kesalahan saat menyimpan password.", 500);
  }
}
