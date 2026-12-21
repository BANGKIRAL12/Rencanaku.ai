import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { getDb } from "@/server/db/client";
import { auth } from "@/server/db/schema";
import {
  apiError,
  extractZodFieldErrors,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import {
  hashPassword,
  PASSWORD_MIN_LENGTH,
  verifyPassword,
} from "@/server/auth/password";
import { establishSession, requireSession } from "@/server/auth/session";

export const dynamic = "force-dynamic";

const changePasswordSchema = z
  .object({
    current: z
      .string({ error: "Password saat ini wajib diisi." })
      .min(1, "Password saat ini wajib diisi.")
      .max(256, "Password maksimal 256 karakter."),
    next: z
      .string({ error: "Password baru wajib diisi." })
      .min(
        PASSWORD_MIN_LENGTH,
        `Password baru minimal ${PASSWORD_MIN_LENGTH} karakter.`
      )
      .max(256, "Password maksimal 256 karakter."),
    confirm: z.string({ error: "Konfirmasi password wajib diisi." }),
  })
  .refine((data) => data.next === data.confirm, {
    message: "Konfirmasi password tidak sama.",
    path: ["confirm"],
  });

export async function POST(request: Request): Promise<NextResponse> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: false,
  });

  if (!authResult.ok) {
    return authResult.response;
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = changePasswordSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data perubahan password tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const storedHash = authResult.authState.passwordHash;
    if (!storedHash) {
      return apiError(
        "UNAUTHENTICATED",
        "Sesi tidak valid atau telah berakhir. Silakan masuk kembali.",
        401
      );
    }

    const currentValid = await verifyPassword(storedHash, parsed.data.current);
    if (!currentValid) {
      return apiError("INVALID_CREDENTIALS", "Password saat ini salah.", 401);
    }

    const newHash = await hashPassword(parsed.data.next);
    const nowIso = new Date().toISOString();
    const db = getDb();

    const updated = db.transaction(
      (tx) =>
        tx
          .update(auth)
          .set({
            password_hash: newHash,
            session_epoch: sql`${auth.session_epoch} + 1`,
            updated_at: nowIso,
          })
          .where(eq(auth.id, 1))
          .returning({ sessionEpoch: auth.session_epoch })
          .get(),
      { behavior: "immediate" }
    );

    if (!updated) {
      return apiError(
        "UNAUTHENTICATED",
        "Sesi tidak valid atau telah berakhir. Silakan masuk kembali.",
        401
      );
    }

    // Perbarui sesi pemanggil ke epoch baru; seluruh sesi lama dengan epoch lama otomatis tidak valid.
    await establishSession(authResult.session, updated.sessionEpoch);
    logger.info("Password berhasil diubah; session_epoch diperbarui");

    return new NextResponse(null, { status: 204, headers: responseHeaders });
  } catch (error) {
    logger.error("Gagal mengubah password", { error });
    return apiError("INTERNAL", "Terjadi kesalahan saat mengubah password.", 500);
  }
}
