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
  createProject,
  createProjectFromPrompt,
  createProjectFromPromptSchema,
  createProjectSchema,
  listProjects,
} from "@/server/db/projects";
import { getDefaultModelId, getGatewayConfig } from "@/server/db/settings";
import { AttachmentProcessError } from "@/server/files/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: true,
  });

  if (!authResult.ok) {
    return authResult.response;
  }

  try {
    const db = getDb();
    const projectList = listProjects(db);
    const response = NextResponse.json(
      { projects: projectList },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal memuat daftar proyek", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memuat daftar proyek.",
      500
    );
  }
}

export async function POST(request: Request): Promise<NextResponse> {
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

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const rawBody = bodyResult.data;
  const isPromptPayload =
    typeof rawBody === "object" && rawBody !== null && "text" in rawBody;

  if (isPromptPayload) {
    const parsedPrompt = createProjectFromPromptSchema.safeParse(rawBody);
    if (!parsedPrompt.success) {
      return apiError("VALIDATION", "Data prompt tidak valid.", 422, {
        fieldErrors: extractZodFieldErrors(parsedPrompt.error.issues),
      });
    }

    try {
      const db = getDb();
      const gateway = getGatewayConfig(db);
      if (!gateway.baseUrl) {
        const errorResponse = apiError(
          "GATEWAY_NOT_CONFIGURED",
          "Atur gateway terlebih dahulu di Pengaturan sebelum membuat proyek.",
          409
        );
        mergeSetCookieHeaders(responseHeaders, errorResponse);
        return errorResponse;
      }

      const effectiveModelId =
        parsedPrompt.data.modelId ?? getDefaultModelId(db);
      const { project } = createProjectFromPrompt(db, {
        text: parsedPrompt.data.text,
        attachmentIds: parsedPrompt.data.attachmentIds,
        modelId: effectiveModelId,
      });
      logger.info("Proyek baru dibuat dari prompt", { projectId: project.id });

      const response = NextResponse.json(
        { projectId: project.id, project },
        { status: 201, headers: { "Cache-Control": "no-store" } }
      );
      mergeSetCookieHeaders(responseHeaders, response);
      return response;
    } catch (error) {
      if (error instanceof AttachmentProcessError) {
        const errorResponse = apiError(error.code, error.message, error.status);
        mergeSetCookieHeaders(responseHeaders, errorResponse);
        return errorResponse;
      }
      logger.error("Gagal membuat proyek dari prompt", { error });
      return apiError(
        "INTERNAL",
        "Terjadi kesalahan saat membuat proyek.",
        500
      );
    }
  }

  const parsed = createProjectSchema.safeParse(rawBody);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data proyek tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const project = createProject(db, { title: parsed.data.title });
    logger.info("Proyek baru dibuat", { projectId: project.id });

    const response = NextResponse.json(
      { projectId: project.id, project },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal membuat proyek baru", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat membuat proyek.",
      500
    );
  }
}
