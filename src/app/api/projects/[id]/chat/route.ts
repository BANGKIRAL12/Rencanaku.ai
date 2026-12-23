import { z } from "zod";
import { logger } from "@/lib/logger";
import {
  buildTemporaryUserModelMessage,
  generateAndSaveProjectTitle,
  isTitleEligibleForAutoUpdate,
  TEMP_CHAT_SYSTEM_PROMPT,
} from "@/server/ai/chat";
import { buildRoleContext } from "@/server/ai/context";
import { streamTextFromGateway } from "@/server/ai/gateway";
import {
  applyFeatureNotesPipeline,
  attachImagesToLatestUserMessage,
  buildAnalisisExtraInstruction,
  generateFeatureListPipeline,
  generateStackQuestionsPipeline,
  hasPendingFeatureClarification,
  hasPriorAssistantReplyInAnalisis,
  saveAnalisisDecisionAndAdvance,
  verifyStackPipeline,
} from "@/server/ai/pipeline";
import { classifyUserIntent } from "@/server/ai/roles";
import {
  acquireProjectRun,
  cancelProjectRun,
  estimateMessagesTokens,
  estimateTextTokens,
  finishProjectRun,
  type ActiveAiRun,
} from "@/server/ai/runs";
import {
  AiGatewayError,
  isAbortLikeError,
  RunAbortedError,
} from "@/server/ai/schemas";
import { createSseResponse } from "@/server/ai/sse";
import {
  apiError,
  extractZodFieldErrors,
  parseJsonBody,
  verifyOrigin,
  type ApiErrorCode,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import {
  moveDraftRowsToProjectFolder,
  validateDraftAttachmentsForMessage,
} from "@/server/db/attachments";
import { getDb } from "@/server/db/client";
import {
  countProjectUserMessages,
  getActiveCardMessage,
  getLatestActiveMessage,
  getLatestAssistantTextMessageBefore,
  getLatestUserMessage,
  getMessageAttachments,
  insertMessageSequential,
  markMessagesSuperseded,
} from "@/server/db/messages";
import { getModelById } from "@/server/db/models";
import { getProjectById, isSafeProjectId } from "@/server/db/projects";
import { getDefaultModelId, getGatewayConfig } from "@/server/db/settings";
import { AttachmentProcessError } from "@/server/files/errors";
import { rollbackMovedFiles } from "@/server/files/storage";
import {
  MAX_ATTACHMENT_IDS_PER_MESSAGE,
  PROMPT_MAX_LENGTH,
  type ChatMessageRecord,
  type ErrorCardPayload,
} from "@/types/project";
import { parseStackConfirmPayload } from "@/types/stack";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const chatRequestSchema = z
  .object({
    text: z
      .string({ error: "Teks pesan harus berupa string." })
      .refine((value) => value.length <= PROMPT_MAX_LENGTH, {
        message: `Teks pesan maksimal ${PROMPT_MAX_LENGTH.toLocaleString("id-ID")} karakter.`,
      })
      .optional(),
    attachmentIds: z
      .array(
        z
          .string({ error: "ID lampiran tidak valid." })
          .trim()
          .min(1, "ID lampiran tidak boleh kosong.")
          .max(128, "ID lampiran terlalu panjang.")
      )
      .max(
        MAX_ATTACHMENT_IDS_PER_MESSAGE,
        `Terlalu banyak lampiran dalam satu pesan (maksimal ${MAX_ATTACHMENT_IDS_PER_MESSAGE}).`
      )
      .optional(),
    modelId: z
      .string({ error: "ID model wajib berupa string." })
      .trim()
      .min(1, "ID model wajib diisi.")
      .max(200, "ID model maksimal 200 karakter.")
      .optional(),
    context: z
      .object({
        promptBlockId: z.string().trim().min(1).max(128).optional(),
        sectionRef: z.string().trim().min(1).max(200).optional(),
      })
      .optional(),
    resume: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.resume) {
      return;
    }
    const hasText = (value.text ?? "").trim().length > 0;
    const hasAttachments = (value.attachmentIds?.length ?? 0) > 0;
    if (!hasText && !hasAttachments) {
      ctx.addIssue({
        code: "custom",
        path: ["text"],
        message: "Teks pesan atau lampiran wajib diisi.",
      });
    }
  });

function mapChatError(error: unknown): { code: ApiErrorCode; message: string } {
  if (error instanceof AiGatewayError) {
    return { code: error.code, message: error.message };
  }
  return {
    code: "INTERNAL",
    message: "Terjadi kesalahan saat memproses jawaban AI.",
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

  const parsed = chatRequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data permintaan chat tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  const db = getDb();
  const project = getProjectById(db, projectId);
  if (!project) {
    return apiError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
  }

  const gatewayConfig = getGatewayConfig(db);
  if (!gatewayConfig.baseUrl || !gatewayConfig.baseUrl.trim()) {
    return apiError(
      "GATEWAY_NOT_CONFIGURED",
      "Gateway AI belum diatur. Buka Pengaturan untuk mengisi Base URL dan API key.",
      409
    );
  }

  const resolvedModelId =
    parsed.data.modelId?.trim() ||
    project.model_id?.trim() ||
    getDefaultModelId(db)?.trim() ||
    "";

  if (!resolvedModelId) {
    return apiError("VALIDATION", "Pilih model AI terlebih dahulu.", 422, {
      fieldErrors: { modelId: ["Pilih model AI terlebih dahulu."] },
    });
  }

  const modelRecord = getModelById(db, resolvedModelId);
  const modelSupportsImage = modelRecord ? modelRecord.supportsImage : true;

  const isResume = parsed.data.resume === true;
  let targetUserMessage: ChatMessageRecord | null = null;
  let supersedeIdsOnRetry: string[] = [];

  if (isResume) {
    const latestActive = getLatestActiveMessage(db, projectId);
    if (!latestActive) {
      return apiError(
        "VALIDATION",
        "Tidak ada pesan pengguna untuk dilanjutkan.",
        422
      );
    }

    if (latestActive.role === "user") {
      targetUserMessage = latestActive;
    } else {
      const latestUser = getLatestUserMessage(db, projectId);
      if (!latestUser) {
        return apiError(
          "VALIDATION",
          "Tidak ada pesan pengguna untuk dijalankan ulang.",
          422
        );
      }
      targetUserMessage = latestUser;
      supersedeIdsOnRetry = [latestActive.id];
    }
  } else {
    const incomingAttachmentIds = parsed.data.attachmentIds ?? [];
    let draftRows;
    try {
      draftRows = validateDraftAttachmentsForMessage(
        db,
        incomingAttachmentIds,
        modelSupportsImage
      );
    } catch (error) {
      if (error instanceof AttachmentProcessError) {
        return apiError(error.code, error.message, error.status);
      }
      logger.error("Gagal memvalidasi lampiran pesan", { projectId, error });
      return apiError(
        "INTERNAL",
        "Terjadi kesalahan saat memvalidasi lampiran.",
        500
      );
    }

    let attachmentUpdates: Array<{ id: string; path: string }> = [];
    let movedFiles: Array<{ fromRelativePath: string; toRelativePath: string }> =
      [];

    if (draftRows.length > 0) {
      try {
        const moved = moveDraftRowsToProjectFolder(draftRows, projectId);
        attachmentUpdates = moved.updates;
        movedFiles = moved.movedFiles;
      } catch (error) {
        if (error instanceof AttachmentProcessError) {
          return apiError(error.code, error.message, error.status);
        }
        logger.error("Gagal memindahkan berkas lampiran", { projectId, error });
        return apiError(
          "INTERNAL",
          "Terjadi kesalahan saat menyiapkan lampiran.",
          500
        );
      }
    }

    try {
      targetUserMessage = insertMessageSequential(db, {
        projectId,
        role: "user",
        kind: "text",
        contentMd: parsed.data.text ?? "",
        contextPromptId: parsed.data.context?.promptBlockId ?? null,
        modelId: resolvedModelId,
        attachmentUpdates,
        touchProjectModelId: true,
      });
    } catch (error) {
      if (movedFiles.length > 0) {
        rollbackMovedFiles(movedFiles);
      }
      logger.error("Gagal menyimpan pesan pengguna", { projectId, error });
      return apiError(
        "INTERNAL",
        "Terjadi kesalahan saat menyimpan pesan.",
        500
      );
    }
  }

  const isFiturStage = project.stage === "fitur";
  const isStackStage = project.stage === "stack";
  const isVerifikasiStage = project.stage === "verifikasi";

  let run: ActiveAiRun;
  try {
    run = acquireProjectRun(db, {
      projectId,
      role: isFiturStage
        ? "fitur"
        : isStackStage || isVerifikasiStage
          ? "arsitek"
          : "analis",
      stage: project.stage,
      modelId: resolvedModelId,
      externalSignal: request.signal,
    });
  } catch (error) {
    if (error instanceof AiGatewayError) {
      return apiError(error.code, error.message, error.status);
    }
    logger.error("Gagal mengunci run AI proyek", { projectId, error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memulai proses AI.",
      500
    );
  }

  if (supersedeIdsOnRetry.length > 0) {
    try {
      markMessagesSuperseded(db, projectId, supersedeIdsOnRetry);
    } catch (error) {
      logger.warn("Gagal menandai pesan lama sebagai digantikan", {
        projectId,
        error,
      });
    }
  }

  const userAttachments = getMessageAttachments(db, targetUserMessage.id);
  const isAnalisisStage = project.stage === "analisis";
  const isAnalisisFollowUp =
    isAnalisisStage &&
    hasPriorAssistantReplyInAnalisis(db, projectId, targetUserMessage.seq);
  const fallbackModelMessages = [
    buildTemporaryUserModelMessage(targetUserMessage.content_md, userAttachments, {
      modelSupportsImage,
    }),
  ];

  const isFirstUserMessage =
    countProjectUserMessages(db, projectId) === 1 &&
    targetUserMessage.seq === 1;
  const shouldGenerateTitle =
    isFirstUserMessage &&
    isTitleEligibleForAutoUpdate(
      project.title,
      targetUserMessage.content_md,
      userAttachments[0]?.filename
    );

  const sseResponse = createSseResponse(
    async (writer) => {
      let partialText = "";
      let runFinished = false;
      let activeSystemPrompt = TEMP_CHAT_SYSTEM_PROMPT;
      let activeModelMessages = fallbackModelMessages;
      let extraUsageIn = 0;
      let extraUsageOut = 0;
      let extraUsageEstimated = false;

      const onStreamAbort = (): void => {
        if (!run.abortController.signal.aborted) {
          run.abortController.abort(writer.signal.reason);
        }
      };

      if (writer.signal.aborted) {
        onStreamAbort();
      } else {
        writer.signal.addEventListener("abort", onStreamAbort, { once: true });
      }

      try {
        writer.send("meta", { runId: run.id });

        if (run.abortController.signal.aborted) {
          throw new RunAbortedError("Permintaan dibatalkan.");
        }

        if (isAnalisisFollowUp) {
          const priorAssistant = getLatestAssistantTextMessageBefore(
            db,
            projectId,
            targetUserMessage.seq
          );
          const routerInputText =
            targetUserMessage.content_md.trim() ||
            (userAttachments.length > 0
              ? `Pengguna mengirim ${userAttachments.length} lampiran.`
              : "");

          let routerIntent: "proceed" | "discuss" | "revise" = "discuss";
          try {
            const routerResult = await classifyUserIntent({
              db,
              modelId: resolvedModelId,
              currentStage: "analisis",
              userMessage: routerInputText,
              lastAssistantExcerpt: priorAssistant?.content_md,
              abortSignal: run.abortController.signal,
            });
            routerIntent = routerResult.data.intent;
            extraUsageIn += routerResult.usage.tokensIn;
            extraUsageOut += routerResult.usage.tokensOut;
            extraUsageEstimated =
              extraUsageEstimated || routerResult.usage.estimated;
          } catch (routerError) {
            if (
              run.abortController.signal.aborted ||
              writer.signal.aborted ||
              isAbortLikeError(routerError)
            ) {
              throw routerError;
            }
            logger.warn(
              "Klasifikasi Router gagal; diperlakukan sebagai discuss",
              {
                projectId,
                runId: run.id,
                error: routerError,
              }
            );
            routerIntent = "discuss";
          }

          if (run.abortController.signal.aborted) {
            throw new RunAbortedError("Permintaan dibatalkan.");
          }

          if (routerIntent === "proceed" || routerIntent === "revise") {
            writer.send("progress", {
              step: 0,
              total: 1,
              label: "Berpindah ke tahap Fitur",
            });

            saveAnalisisDecisionAndAdvance(db, {
              projectId,
              intent: routerIntent,
              trigger: "router",
              replyInput: targetUserMessage.content_md,
            });

            const featureResult = await generateFeatureListPipeline({
              db,
              projectId,
              modelId: resolvedModelId,
              instruction:
                routerIntent === "revise"
                  ? targetUserMessage.content_md.trim() || null
                  : null,
              originMessageId: targetUserMessage.id,
              attachmentRows: userAttachments,
              modelSupportsImage,
              abortSignal: run.abortController.signal,
              onProgress: (progress) => {
                writer.send("progress", progress);
              },
            });

            const combinedUsage = {
              tokensIn: extraUsageIn + featureResult.usage.tokensIn,
              tokensOut: extraUsageOut + featureResult.usage.tokensOut,
              estimated: extraUsageEstimated || featureResult.usage.estimated,
            };
            finishProjectRun(db, run, {
              status: "selesai",
              usage: combinedUsage,
            });
            runFinished = true;

            writer.send("card", {
              messageId: featureResult.messageId,
              cardType: "fitur",
              payload: featureResult.payload,
            });
            writer.send("usage", {
              in: combinedUsage.tokensIn,
              out: combinedUsage.tokensOut,
              estimated: combinedUsage.estimated,
            });
            writer.send("done", { messageId: featureResult.messageId });
            return;
          }
        }

        if (isFiturStage) {
          const activeFinalCard = getActiveCardMessage(
            db,
            projectId,
            "fitur_final"
          );
          const activeChecklistCard = getActiveCardMessage(
            db,
            projectId,
            "fitur"
          );
          let checklistSubmitted = false;
          if (activeChecklistCard?.state_json) {
            try {
              const parsedState = JSON.parse(
                activeChecklistCard.state_json
              ) as Record<string, unknown>;
              checklistSubmitted = parsedState.submitted === true;
            } catch {
              checklistSubmitted = false;
            }
          }
          const shouldReviseFinal =
            activeFinalCard !== null ||
            checklistSubmitted ||
            hasPendingFeatureClarification(db, projectId);

          if (shouldReviseFinal) {
            const noteResult = await applyFeatureNotesPipeline({
              db,
              projectId,
              modelId: resolvedModelId,
              note: targetUserMessage.content_md.trim(),
              checkedExtras: [],
              originMessageId: targetUserMessage.id,
              abortSignal: run.abortController.signal,
              onProgress: (progress) => {
                writer.send("progress", progress);
              },
            });

            finishProjectRun(db, run, {
              status: "selesai",
              usage: noteResult.usage,
            });
            runFinished = true;

            if (noteResult.kind === "clarification") {
              writer.send("delta", { text: noteResult.clarificationText });
              writer.send("usage", {
                in: noteResult.usage.tokensIn,
                out: noteResult.usage.tokensOut,
                estimated: noteResult.usage.estimated,
              });
              writer.send("done", { messageId: noteResult.messageId });
              return;
            }

            writer.send("card", {
              messageId: noteResult.messageId,
              cardType: "fitur_final",
              payload: noteResult.payload,
            });
            writer.send("usage", {
              in: noteResult.usage.tokensIn,
              out: noteResult.usage.tokensOut,
              estimated: noteResult.usage.estimated,
            });
            writer.send("done", { messageId: noteResult.messageId });
            return;
          }

          const featureResult = await generateFeatureListPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
            instruction: targetUserMessage.content_md.trim() || null,
            originMessageId: targetUserMessage.id,
            attachmentRows: userAttachments,
            modelSupportsImage,
            abortSignal: run.abortController.signal,
            onProgress: (progress) => {
              writer.send("progress", progress);
            },
          });

          finishProjectRun(db, run, {
            status: "selesai",
            usage: featureResult.usage,
          });
          runFinished = true;

          writer.send("card", {
            messageId: featureResult.messageId,
            cardType: "fitur",
            payload: featureResult.payload,
          });
          writer.send("usage", {
            in: featureResult.usage.tokensIn,
            out: featureResult.usage.tokensOut,
            estimated: featureResult.usage.estimated,
          });
          writer.send("done", { messageId: featureResult.messageId });
          return;
        }

        if (isStackStage) {
          const wizardResult = await generateStackQuestionsPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
            instruction: targetUserMessage.content_md.trim() || null,
            originMessageId: targetUserMessage.id,
            abortSignal: run.abortController.signal,
            onProgress: (progress) => {
              writer.send("progress", progress);
            },
          });

          finishProjectRun(db, run, {
            status: "selesai",
            usage: wizardResult.usage,
          });
          runFinished = true;

          writer.send("card", {
            messageId: wizardResult.messageId,
            cardType: "stack_wizard",
            payload: wizardResult.payload,
          });
          writer.send("usage", {
            in: wizardResult.usage.tokensIn,
            out: wizardResult.usage.tokensOut,
            estimated: wizardResult.usage.estimated,
          });
          writer.send("done", { messageId: wizardResult.messageId });
          return;
        }

        if (isVerifikasiStage) {
          const activeConfirmCard = getActiveCardMessage(
            db,
            projectId,
            "stack_confirm"
          );
          const previousPayload = parseStackConfirmPayload(
            activeConfirmCard?.payload_json
          );

          const verifyResult = await verifyStackPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
            userChangeInstruction: targetUserMessage.content_md.trim() || null,
            previousPayload,
            originMessageId: targetUserMessage.id,
            abortSignal: run.abortController.signal,
            onProgress: (progress) => {
              writer.send("progress", progress);
            },
          });

          finishProjectRun(db, run, {
            status: "selesai",
            usage: verifyResult.usage,
          });
          runFinished = true;

          writer.send("card", {
            messageId: verifyResult.messageId,
            cardType: "stack_confirm",
            payload: verifyResult.payload,
          });
          writer.send("usage", {
            in: verifyResult.usage.tokensIn,
            out: verifyResult.usage.tokensOut,
            estimated: verifyResult.usage.estimated,
          });
          writer.send("done", { messageId: verifyResult.messageId });
          return;
        }

        if (isAnalisisStage) {
          const extraInstruction = isAnalisisFollowUp
            ? undefined
            : buildAnalisisExtraInstruction(
                targetUserMessage.content_md,
                userAttachments.length
              );
          const builtContext = await buildRoleContext({
            db,
            projectId,
            role: "analis",
            modelId: resolvedModelId,
            stage: "analisis",
            originMessageId: targetUserMessage.id,
            extraSystemInstruction: extraInstruction,
            abortSignal: run.abortController.signal,
          });
          activeSystemPrompt = builtContext.system;
          activeModelMessages = attachImagesToLatestUserMessage(
            builtContext.messages,
            userAttachments,
            { modelSupportsImage }
          );
        }

        if (run.abortController.signal.aborted) {
          throw new RunAbortedError("Permintaan dibatalkan.");
        }

        const result = await streamTextFromGateway({
          db,
          modelId: resolvedModelId,
          system: activeSystemPrompt,
          messages: activeModelMessages,
          abortSignal: run.abortController.signal,
          onDelta: (deltaText) => {
            partialText += deltaText;
            const sent = writer.send("delta", { text: deltaText });
            if (!sent && !run.abortController.signal.aborted) {
              run.abortController.abort(new Error("Koneksi klien terputus."));
            }
          },
        });

        const assistantMessage = insertMessageSequential(db, {
          projectId,
          role: "assistant",
          kind: "text",
          contentMd: result.text,
          interrupted: false,
          modelId: resolvedModelId,
        });

        const combinedUsage = {
          tokensIn: result.usage.tokensIn + extraUsageIn,
          tokensOut: result.usage.tokensOut + extraUsageOut,
          estimated: result.usage.estimated || extraUsageEstimated,
        };

        finishProjectRun(db, run, {
          status: "selesai",
          usage: combinedUsage,
        });
        runFinished = true;

        writer.send("usage", {
          in: combinedUsage.tokensIn,
          out: combinedUsage.tokensOut,
          estimated: combinedUsage.estimated,
        });
        writer.send("done", { messageId: assistantMessage.id });

        if (shouldGenerateTitle) {
          const titlePrompt =
            targetUserMessage.content_md.trim() ||
            userAttachments[0]?.filename ||
            "";
          void generateAndSaveProjectTitle({
            db,
            projectId,
            modelId: resolvedModelId,
            promptText: titlePrompt,
            expectedInitialTitle: project.title,
          });
        }
      } catch (error) {
        const wasAborted =
          run.abortController.signal.aborted ||
          writer.signal.aborted ||
          isAbortLikeError(error);

        if (wasAborted) {
          const estimatedUsage = {
            tokensIn:
              estimateMessagesTokens(activeSystemPrompt, activeModelMessages) +
              extraUsageIn,
            tokensOut: estimateTextTokens(partialText) + extraUsageOut,
            estimated: true,
          };

          let savedMessageId: string | undefined;
          try {
            const interruptedMessage = insertMessageSequential(db, {
              projectId,
              role: "assistant",
              kind: "text",
              contentMd: partialText,
              interrupted: true,
              modelId: resolvedModelId,
            });
            savedMessageId = interruptedMessage.id;
          } catch (saveError) {
            logger.error("Gagal menyimpan pesan yang dihentikan", {
              projectId,
              runId: run.id,
              error: saveError,
            });
          }

          if (!runFinished) {
            finishProjectRun(db, run, {
              status: "dibatalkan",
              usage: estimatedUsage,
              errorCode: "ABORTED",
            });
            runFinished = true;
          }

          writer.send("usage", {
            in: estimatedUsage.tokensIn,
            out: estimatedUsage.tokensOut,
            estimated: true,
          });
          writer.send("done", { messageId: savedMessageId });
          return;
        }

        const mapped = mapChatError(error);
        const estimatedUsage = {
          tokensIn:
            estimateMessagesTokens(activeSystemPrompt, activeModelMessages) +
            extraUsageIn,
          tokensOut: estimateTextTokens(partialText) + extraUsageOut,
          estimated: true,
        };

        const errorPayload: ErrorCardPayload = {
          code: mapped.code,
          message: mapped.message,
          ...(partialText.length > 0 ? { interruptedText: partialText } : {}),
        };

        try {
          insertMessageSequential(db, {
            projectId,
            role: "assistant",
            kind: "card",
            cardType: "error",
            contentMd: mapped.message,
            payloadJson: JSON.stringify(errorPayload),
            interrupted: partialText.length > 0,
            modelId: resolvedModelId,
          });
        } catch (saveError) {
          logger.error("Gagal menyimpan kartu error chat", {
            projectId,
            runId: run.id,
            error: saveError,
          });
        }

        if (!runFinished) {
          finishProjectRun(db, run, {
            status: "gagal",
            usage: estimatedUsage,
            errorCode: mapped.code,
          });
          runFinished = true;
        }

        logger.warn("Aliran chat AI berakhir dengan galat", {
          projectId,
          runId: run.id,
          code: mapped.code,
        });
        writer.send("error", mapped);
      } finally {
        writer.signal.removeEventListener("abort", onStreamAbort);
        if (!runFinished) {
          try {
            finishProjectRun(db, run, {
              status: "dibatalkan",
              errorCode: "ABORTED",
            });
          } catch (finishError) {
            logger.error("Gagal melepas kunci run AI", {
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
      mapError: mapChatError,
    }
  );

  return appendSetCookies(responseHeaders, sseResponse);
}
