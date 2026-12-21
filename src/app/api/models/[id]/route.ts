import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  mergeSetCookieHeaders,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  isSafeModelId,
  updateModel,
  updateModelSchema,
} from "@/server/db/models";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function decodeModelId(rawId: string): string {
  try {
    return decodeURIComponent(rawId);
  } catch {
    return rawId;
  }
}

export async function PUT(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: true,
  });

  if (!authResult.ok) {
    return authResult.response;
  }

  const { id: rawId } = await context.params;
  const modelId = decodeModelId(rawId);
  if (!isSafeModelId(modelId)) {
    return apiError("VALIDATION", "ID model tidak valid.", 422);
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = updateModelSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data model tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const updated = updateModel(db, modelId, parsed.data);
    if (!updated) {
      const notFoundResponse = apiError(
        "NOT_FOUND",
        "Model tidak ditemukan.",
        404
      );
      mergeSetCookieHeaders(responseHeaders, notFoundResponse);
      return notFoundResponse;
    }

    logger.info("Pengaturan model diperbarui", {
      modelId: updated.id,
      supportsImage: updated.supportsImage,
      capabilitySource: updated.capabilitySource,
    });

    const response = NextResponse.json(
      { model: updated },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal memperbarui pengaturan model", { modelId, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat menyimpan pengaturan model.",
      500
    );
  }
}
