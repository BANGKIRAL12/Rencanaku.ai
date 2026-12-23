import { logger } from "@/lib/logger";
import {
  applyFeatureNotesPipeline,
  approveStack,
  assertActionAllowedForStage,
  confirmFinalFeatures,
  generateFeatureListPipeline,
  generateStackQuestionsPipeline,
  markStackConfirmContinueUnverified,
  projectActionSchema,
  saveAnalisisDecisionAndAdvance,
  submitStackAnswers,
  verifyStackPipeline,
} from "@/server/ai/pipeline";
import {
  acquireProjectRun,
  cancelProjectRun,
  finishProjectRun,
  type ActiveAiRun,
} from "@/server/ai/runs";
import { AiGatewayError, isAbortLikeError } from "@/server/ai/schemas";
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
import {
  listProjectFeatures,
  saveFeatureSelections,
} from "@/server/db/features";
import {
  getActiveCardMessage,
  getMessageById,
  updateMessageStateJson,
} from "@/server/db/messages";
import { getProjectById, isSafeProjectId } from "@/server/db/projects";
import { getDefaultModelId, getGatewayConfig } from "@/server/db/settings";
import {
  FEATURE_EXTRA_MAX_LENGTH,
  parseFeatureCardPayload,
  parseFeatureFinalPayload,
  parseFeatureFinalState,
  type FeatureCardExtraItem,
  type FeatureCardState,
} from "@/types/features";
import {
  isStackQuestionAnswered,
  parseStackConfirmPayload,
  parseStackConfirmState,
  parseStackWizardPayload,
  parseStackWizardState,
  sanitizeStackWizardAnswers,
} from "@/types/stack";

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

  // Pra-validasi khusus aksi sebelum mengunci run.
  if (actionPayload.action === "proceed") {
    const gatewayConfig = getGatewayConfig(db);
    if (!gatewayConfig.baseUrl || !gatewayConfig.baseUrl.trim()) {
      return apiError(
        "GATEWAY_NOT_CONFIGURED",
        "Gateway AI belum diatur. Buka Pengaturan untuk mengisi Base URL dan API key.",
        409
      );
    }
    if (resolvedModelId === "system") {
      return apiError("VALIDATION", "Pilih model AI terlebih dahulu.", 422, {
        fieldErrors: { modelId: ["Pilih model AI terlebih dahulu."] },
      });
    }
  }

  if (actionPayload.action === "submit_features") {
    const cardMessage = getMessageById(db, projectId, actionPayload.messageId);
    if (
      !cardMessage ||
      cardMessage.kind !== "card" ||
      cardMessage.card_type !== "fitur"
    ) {
      return apiError("NOT_FOUND", "Kartu daftar fitur tidak ditemukan.", 404);
    }
    if (cardMessage.superseded === 1) {
      return apiError(
        "CONFLICT",
        "Kartu ini sudah digantikan dan tidak dapat dikirim.",
        409
      );
    }
    if (cardMessage.state_json) {
      try {
        const existingState = JSON.parse(cardMessage.state_json) as Record<
          string,
          unknown
        >;
        if (existingState?.submitted === true) {
          return apiError(
            "CONFLICT",
            "Pilihan fitur dari kartu ini sudah dikirim sebelumnya.",
            409
          );
        }
      } catch {
        // Abaikan state rusak.
      }
    }

    const cardPayload = parseFeatureCardPayload(cardMessage.payload_json);
    const cleanedExtras: FeatureCardExtraItem[] = actionPayload.extras
      .map((item) => ({
        text: item.text.trim().slice(0, FEATURE_EXTRA_MAX_LENGTH),
        checked: item.checked,
      }))
      .filter((item) => item.text.length > 0);

    const selectedCatalogCount = cardPayload
      ? cardPayload.features.filter(
          (feat) => actionPayload.selections[feat.code] === true
        ).length
      : Object.values(actionPayload.selections).filter(Boolean).length;
    const selectedExtraCount = cleanedExtras.filter((ex) => ex.checked).length;

    if (selectedCatalogCount + selectedExtraCount === 0) {
      return apiError(
        "VALIDATION",
        "Pilih minimal satu fitur sebelum mengirim.",
        422,
        { fieldErrors: { selections: ["Pilih minimal satu fitur."] } }
      );
    }

    const hasNoteOrExtras =
      actionPayload.note.trim().length > 0 || selectedExtraCount > 0;
    if (hasNoteOrExtras) {
      const gatewayConfig = getGatewayConfig(db);
      if (!gatewayConfig.baseUrl || !gatewayConfig.baseUrl.trim()) {
        return apiError(
          "GATEWAY_NOT_CONFIGURED",
          "Gateway AI belum diatur. Buka Pengaturan untuk mengisi Base URL dan API key.",
          409
        );
      }
      if (resolvedModelId === "system") {
        return apiError("VALIDATION", "Pilih model AI terlebih dahulu.", 422, {
          fieldErrors: { modelId: ["Pilih model AI terlebih dahulu."] },
        });
      }
    }
  }

  if (actionPayload.action === "confirm_features") {
    const activeFinalCard = getActiveCardMessage(db, projectId, "fitur_final");
    if (!activeFinalCard) {
      return apiError(
        "CONFLICT",
        "Belum ada ringkasan fitur final aktif untuk dikonfirmasi.",
        409
      );
    }
    const finalState = parseFeatureFinalState(activeFinalCard.state_json);
    if (finalState.confirmed) {
      return apiError(
        "CONFLICT",
        "Fitur final sudah dikonfirmasi sebelumnya.",
        409
      );
    }
    const finalPayload = parseFeatureFinalPayload(activeFinalCard.payload_json);
    const selectedCount = listProjectFeatures(db, projectId).filter(
      (feat) => feat.selected === 1
    ).length;
    if (!finalPayload || selectedCount === 0) {
      return apiError(
        "VALIDATION",
        "Pilih minimal satu fitur sebelum konfirmasi.",
        422
      );
    }
  }

  if (actionPayload.action === "submit_stack_answers") {
    const cardMessage = getMessageById(db, projectId, actionPayload.messageId);
    if (
      !cardMessage ||
      cardMessage.kind !== "card" ||
      cardMessage.card_type !== "stack_wizard"
    ) {
      return apiError(
        "NOT_FOUND",
        "Kartu wizard pertanyaan stack tidak ditemukan.",
        404
      );
    }
    if (cardMessage.superseded === 1) {
      return apiError(
        "CONFLICT",
        "Kartu wizard stack ini sudah digantikan dan bersifat hanya baca.",
        409
      );
    }
    const wizardPayload = parseStackWizardPayload(cardMessage.payload_json);
    if (!wizardPayload || wizardPayload.questions.length === 0) {
      return apiError(
        "CONFLICT",
        "Isi pertanyaan wizard stack tidak valid.",
        409
      );
    }
    const wizardState = parseStackWizardState(
      cardMessage.state_json,
      wizardPayload
    );
    if (wizardState.submitted) {
      return apiError(
        "CONFLICT",
        "Jawaban wizard stack dari kartu ini sudah dikirim sebelumnya.",
        409
      );
    }
    const sanitized = sanitizeStackWizardAnswers(
      wizardPayload,
      actionPayload.answers
    );
    const missing = wizardPayload.questions.filter(
      (q) => !isStackQuestionAnswered(q, sanitized[q.id])
    );
    if (missing.length > 0) {
      const fieldErrors: Record<string, string[]> = {};
      for (const q of missing) {
        fieldErrors[`answers.${q.id}`] = ["Pertanyaan ini wajib dijawab."];
      }
      return apiError(
        "VALIDATION",
        `Pertanyaan "${missing[0]!.title}" belum dijawab dengan lengkap.`,
        422,
        { fieldErrors }
      );
    }
  }

  if (actionPayload.action === "retry_stack_verification") {
    const gatewayConfig = getGatewayConfig(db);
    if (!gatewayConfig.baseUrl || !gatewayConfig.baseUrl.trim()) {
      return apiError(
        "GATEWAY_NOT_CONFIGURED",
        "Gateway AI belum diatur. Buka Pengaturan untuk mengisi Base URL dan API key.",
        409
      );
    }
    if (resolvedModelId === "system") {
      return apiError("VALIDATION", "Pilih model AI terlebih dahulu.", 422, {
        fieldErrors: { modelId: ["Pilih model AI terlebih dahulu."] },
      });
    }
  }

  if (actionPayload.action === "approve_stack") {
    const activeConfirmCard = getActiveCardMessage(db, projectId, "stack_confirm");
    if (!activeConfirmCard) {
      return apiError(
        "CONFLICT",
        "Belum ada kartu konfirmasi stack aktif untuk disetujui.",
        409
      );
    }
    const confirmState = parseStackConfirmState(activeConfirmCard.state_json);
    if (confirmState.approved) {
      return apiError("CONFLICT", "Stack sudah disetujui sebelumnya.", 409);
    }
    const confirmPayload = parseStackConfirmPayload(activeConfirmCard.payload_json);
    if (!confirmPayload || confirmPayload.rows.length === 0) {
      return apiError("CONFLICT", "Data kartu konfirmasi stack tidak valid.", 409);
    }
    const hasUnreachable = confirmPayload.rows.some((r) => r.status === "unreachable");
    const allowedUnverified =
      actionPayload.allowUnverified === true ||
      confirmState.continueUnverified === true ||
      confirmPayload.unverifiedMode === true;
    if (hasUnreachable && !allowedUnverified) {
      return apiError(
        "CONFLICT",
        "Registry belum terjangkau. Pilih Coba lagi atau Lanjut tanpa verifikasi terlebih dahulu.",
        409
      );
    }
  }

  let run: ActiveAiRun;
  try {
    run = acquireProjectRun(db, {
      projectId,
      role:
        actionPayload.action === "proceed" ||
        actionPayload.action === "submit_features"
          ? "fitur"
          : actionPayload.action === "confirm_features" ||
              actionPayload.action === "submit_stack_answers" ||
              actionPayload.action === "retry_stack_verification" ||
              actionPayload.action === "approve_stack" ||
              actionPayload.action === "continue_unverified_stack"
            ? "arsitek"
            : "router",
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

        if (actionPayload.action === "proceed") {
          writer.send("progress", {
            step: 0,
            total: 1,
            label: "Berpindah ke tahap Fitur",
          });

          saveAnalisisDecisionAndAdvance(db, {
            projectId,
            intent: "proceed",
            trigger: "button",
            replyInput: null,
          });

          const featureResult = await generateFeatureListPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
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

        if (actionPayload.action === "submit_features") {
          const now = new Date();
          const nowIso = now.toISOString();
          const cardMessage = getMessageById(
            db,
            projectId,
            actionPayload.messageId
          );
          const cardPayload = parseFeatureCardPayload(
            cardMessage?.payload_json
          );

          const cleanedExtras: FeatureCardExtraItem[] = actionPayload.extras
            .map((item) => ({
              text: item.text.trim().slice(0, FEATURE_EXTRA_MAX_LENGTH),
              checked: item.checked,
            }))
            .filter((item) => item.text.length > 0);

          const normalizedSelections: Record<string, boolean> = {};
          if (cardPayload) {
            for (const feat of cardPayload.features) {
              normalizedSelections[feat.code] =
                actionPayload.selections[feat.code] === true;
            }
          } else {
            Object.assign(normalizedSelections, actionPayload.selections);
          }

          const finalState: FeatureCardState = {
            selections: normalizedSelections,
            extras: cleanedExtras,
            note: actionPayload.note,
            submitted: true,
            submittedAt: nowIso,
          };

          writer.send("progress", {
            step: 1,
            total: 1,
            label: "Menyimpan pilihan fitur",
          });

          saveFeatureSelections(db, projectId, normalizedSelections);
          updateMessageStateJson(
            db,
            projectId,
            actionPayload.messageId,
            JSON.stringify(finalState),
            now
          );

          const noteResult = await applyFeatureNotesPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
            note: actionPayload.note,
            checkedExtras: cleanedExtras.filter((ex) => ex.checked),
            abortSignal: run.abortController.signal,
            onProgress: (progress) => {
              writer.send("progress", progress);
            },
            now,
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

        if (actionPayload.action === "confirm_features") {
          writer.send("progress", {
            step: 0,
            total: 1,
            label: "Mengunci fitur dan berpindah ke tahap Stack",
          });

          const confirmResult = confirmFinalFeatures(db, projectId, {
            modelId: resolvedModelId === "system" ? null : resolvedModelId,
          });

          writer.send("delta", { text: confirmResult.confirmationText });

          const gatewayConfig = getGatewayConfig(db);
          const canGenerateWizard =
            Boolean(gatewayConfig.baseUrl && gatewayConfig.baseUrl.trim()) &&
            resolvedModelId !== "system";

          if (!canGenerateWizard) {
            finishProjectRun(db, run, {
              status: "selesai",
              usage: { tokensIn: 0, tokensOut: 0, estimated: false },
            });
            runFinished = true;
            writer.send("done", { messageId: confirmResult.messageId });
            return;
          }

          const wizardResult = await generateStackQuestionsPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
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

        if (actionPayload.action === "submit_stack_answers") {
          writer.send("progress", {
            step: 0,
            total: 3,
            label: "Menyimpan jawaban stack dan berpindah ke tahap Verifikasi",
          });

          const submitResult = submitStackAnswers(db, projectId, {
            messageId: actionPayload.messageId,
            answers: actionPayload.answers,
            modelId: resolvedModelId === "system" ? null : resolvedModelId,
          });

          writer.send("delta", { text: submitResult.confirmationText });

          const gatewayConfig = getGatewayConfig(db);
          const canVerify =
            Boolean(gatewayConfig.baseUrl && gatewayConfig.baseUrl.trim()) &&
            resolvedModelId !== "system";

          if (!canVerify) {
            finishProjectRun(db, run, {
              status: "selesai",
              usage: { tokensIn: 0, tokensOut: 0, estimated: false },
            });
            runFinished = true;
            writer.send("done", { messageId: submitResult.messageId });
            return;
          }

          const verifyResult = await verifyStackPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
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

        if (actionPayload.action === "retry_stack_verification") {
          const verifyResult = await verifyStackPipeline({
            db,
            projectId,
            modelId: resolvedModelId,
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

        if (actionPayload.action === "continue_unverified_stack") {
          const updated = markStackConfirmContinueUnverified(db, projectId);
          finishProjectRun(db, run, {
            status: "selesai",
            usage: { tokensIn: 0, tokensOut: 0, estimated: false },
          });
          runFinished = true;

          writer.send("card", {
            messageId: updated.messageId,
            cardType: "stack_confirm",
            payload: updated.payload,
          });
          writer.send("done", { messageId: updated.messageId });
          return;
        }

        if (actionPayload.action === "approve_stack") {
          writer.send("progress", {
            step: 1,
            total: 1,
            label: "Menyimpan stack dan berpindah ke tahap Style",
          });

          const approveResult = approveStack(db, projectId, {
            allowUnverified: actionPayload.allowUnverified,
            modelId: resolvedModelId === "system" ? null : resolvedModelId,
          });

          finishProjectRun(db, run, {
            status: "selesai",
            usage: { tokensIn: 0, tokensOut: 0, estimated: false },
          });
          runFinished = true;

          writer.send("delta", { text: approveResult.confirmationText });
          writer.send("done", { messageId: approveResult.messageId });
          return;
        }

        throw new AiGatewayError(
          "CONFLICT",
          "Aksi belum tersedia pada tahap ini.",
          409
        );
      } catch (error) {
        const wasAborted =
          run.abortController.signal.aborted ||
          writer.signal.aborted ||
          isAbortLikeError(error);

        if (wasAborted) {
          if (!runFinished) {
            finishProjectRun(db, run, {
              status: "dibatalkan",
              errorCode: "ABORTED",
            });
            runFinished = true;
          }
          writer.send("done", {});
          return;
        }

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
        writer.signal.removeEventListener("abort", onStreamAbort);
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
