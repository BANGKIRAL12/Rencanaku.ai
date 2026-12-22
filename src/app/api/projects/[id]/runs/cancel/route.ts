import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { cancelProjectRun } from "@/server/ai/runs";
import {
  apiError,
  mergeSetCookieHeaders,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { getProjectById, isSafeProjectId } from "@/server/db/projects";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(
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

  const { id } = await context.params;
  if (!isSafeProjectId(id)) {
    return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
  }

  try {
    const db = getDb();
    const project = getProjectById(db, id);
    if (!project) {
      return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
    }

    const cancelled = cancelProjectRun(id);
    if (cancelled) {
      logger.info("Permintaan pembatalan run AI diterima", { projectId: id });
    }

    const response = new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal membatalkan run AI proyek", { projectId: id, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat membatalkan proses AI.",
      500
    );
  }
}
