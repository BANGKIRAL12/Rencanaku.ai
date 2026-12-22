import { logger } from "@/lib/logger";
import {
  assertActionAllowedForStage,
  buildAnalisisTransitionText,
  projectActionSchema,
  saveAnalisisDecisionAndAdvance,
} from "@/server/ai/pipeline";
import {
  acquireProjectRun,
  cancelProjectRun,
  finishProjectRun,
  type ActiveAiRun,
} from "@/server/ai/runs";
import { AiGatewayError } from "@/server/ai/schemas";
import { createSseResponse } from "@/server/ai/sse";
import {
  apiError,
  extractZodFieldErrors,
  parseJsonBody,
  verifyOrigin,
  type ApiErrorCode,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { insertMessageSequential } from "@/server/db/messages";
import { getProjectById, isSafeProjectId } from "@/server/db/projects";
import { getDefaultModelId } from "@/server/db/settings";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function mapActionError(error: unknown): { code: ApiErrorCode; message: string } {
  if (error instanceof AiGatewayError) {
    return { code: error.code, message: error.message };
  }
  return {
    code: "INTERNAL",
    message: "Terjadi kesalahan saat memproses aksi proyek.",
  };
}

function appendSetCookies(from: Headers, target: Response): Response {
  const getSetCookie = (
    from as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const cookies =
    typeof getSetCookie === "function"
      ? getSetCookie.call(from)
      : (() => {
          const single = from.get("set-cookie");
          return single ? [single] : [];
        })();
  for (const cookie of cookies) {
    target.headers.append("set-cookie", cookie);
  }
  return target;
}

export async function POST(
  request: Request,
  context: RouteContext
): Promise<Response> {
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

  const { id: projectId } = await context.params;
  if (!isSafeProjectId(projectId)) {
    return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = projectActionSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data aksi proyek tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  const db = getDb();
  const project = getProjectById(db, projectId);
  if (!project) {
    return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
  }

  const actionPayload = parsed.data;
  try {
    assertActionAllowedForStage(project.stage, actionPayload);
  } catch (error) {
    if (error instanceof AiGatewayError) {
      return apiError(error.code, error.message, error.status);
    }
    return apiError(
      "CONFLICT",
      "Aksi tidak sesuai dengan tahap proyek saat ini.",
      409
    );
  }

  const resolvedModelId =
    project.model_id?.trim() || getDefaultModelId(db)?.trim() || "system";

  let run: ActiveAiRun;
  try {
    run = acquireProjectRun(db, {
      projectId,
      role: "router",
      stage: project.stage,
      modelId: resolvedModelId,
      externalSignal: request.signal,
    });
  } catch (error) {
    if (error instanceof AiGatewayError) {
      return apiError(error.code, error.message, error.status);
    }
    logger.error("Gagal mengunci run aksi proyek", { projectId, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memulai aksi proyek.",
      500
    );
  }

  const sseResponse = createSseResponse(
    async (writer) => {
      let runFinished = false;
      try {
        writer.send("meta", { runId: run.id });

        if (actionPayload.action === "proceed") {
          writer.send("progress", {
            step: 1,
            total: 1,
            label: "Berpindah ke tahap Fitur",
          });

          saveAnalisisDecisionAndAdvance(db, {
            projectId,
            intent: "proceed",
            trigger: "button",
            replyInput: null,
          });

          const transitionText = buildAnalisisTransitionText(
            "proceed",
            "button"
          );
          const assistantMessage = insertMessageSequential(db, {
            projectId,
            role: "assistant",
            kind: "text",
            contentMd: transitionText,
            modelId: resolvedModelId === "system" ? null : resolvedModelId,
          });

          finishProjectRun(db, run, {
            status: "selesai",
            usage: { tokensIn: 0, tokensOut: 0, estimated: false },
          });
          runFinished = true;

          writer.send("delta", { text: transitionText });
          writer.send("done", { messageId: assistantMessage.id });
          return;
        }

        throw new AiGatewayError(
          "CONFLICT",
          "Aksi belum tersedia pada tahap ini.",
          409
        );
      } catch (error) {
        const mapped = mapActionError(error);
        if (!runFinished) {
          finishProjectRun(db, run, {
            status: "gagal",
            errorCode: mapped.code,
          });
          runFinished = true;
        }
        writer.send("error", mapped);
      } finally {
        if (!runFinished) {
          try {
            finishProjectRun(db, run, {
              status: "dibatalkan",
              errorCode: "ABORTED",
            });
          } catch (finishError) {
            logger.error("Gagal melepas kunci run aksi proyek", {
              projectId,
              runId: run.id,
              error: finishError,
            });
          }
        }
      }
    },
    {
      signal: request.signal,
      onCancel: () => {
        cancelProjectRun(projectId);
      },
      mapError: mapActionError,
    }
  );

  return appendSetCookies(responseHeaders, sseResponse);
}
