import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  mergeSetCookieHeaders,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { cancelProjectRun } from "@/server/ai/runs";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  deleteProject,
  getProjectDetail,
  isSafeProjectId,
  updateProject,
  updateProjectSchema,
} from "@/server/db/projects";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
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
    const detail = getProjectDetail(db, id);
    if (!detail) {
      return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
    }

    const response = NextResponse.json(detail, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal memuat detail proyek", { projectId: id, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memuat proyek.",
      500
    );
  }
}

export async function PATCH(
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

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = updateProjectSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data pembaruan proyek tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const updated = updateProject(db, id, { title: parsed.data.title });
    if (!updated) {
      return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
    }

    logger.info("Proyek diperbarui", { projectId: id });
    const response = NextResponse.json(
      { project: updated },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal memperbarui proyek", { projectId: id, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memperbarui proyek.",
      500
    );
  }
}

export async function DELETE(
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
    cancelProjectRun(id);
    const db = getDb();
    const removed = deleteProject(db, id);
    if (!removed) {
      return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
    }

    logger.info("Proyek dihapus", { projectId: id });
    const response = new NextResponse(null, {
      status: 204,
      headers: { "Cache-Control": "no-store" },
    });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal menghapus proyek", { projectId: id, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat menghapus proyek.",
      500
    );
  }
}
