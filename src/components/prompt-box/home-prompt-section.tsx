"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  ApiClientError,
  createProjectFromPrompt,
  deleteAttachment,
  getSettings,
  listModels,
  updateSettings,
  uploadAttachment,
} from "@/lib/api-client";
import { resolveActiveModelId } from "@/lib/model-filter";
import {
  clearPromptDraft,
  PROMPT_DRAFT_DEBOUNCE_MS,
  readPromptDraft,
  writePromptDraft,
} from "@/lib/prompt-draft";
import { STRINGS } from "@/lib/strings";
import {
  clampFrameCount,
  countLogicalAttachmentSlots,
  extractVideoFrames,
  isVideoFile,
  VideoFrameError,
  type VideoFrameProgress,
} from "@/lib/video-frames";
import {
  ATTACHMENT_LIMITS,
  type ClientAttachmentItem,
} from "@/types/attachments";
import type { ModelRecord } from "@/types/models";
import {
  FrameExtractDialog,
  type FrameExtractDialogPhase,
} from "./frame-extract-dialog";
import { PromptBox } from "./prompt-box";

export interface HomePromptSectionProps {
  gatewayConfigured: boolean;
  initialModels: ModelRecord[];
  initialDefaultModelId: string | null;
  initialFrameCount?: number;
  initialSpeechLang?: string;
  initialTranscriptionModel?: string;
}

const HOME_DRAFT_SCOPE = "home";

function isLikelyImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) {
    return true;
  }
  return /\.(png|jpe?g|webp|gif)$/i.test(file.name);
}

function createLocalId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function HomePromptSection({
  gatewayConfigured,
  initialModels,
  initialDefaultModelId,
  initialFrameCount = ATTACHMENT_LIMITS.defaultFramesPerVideo,
  initialSpeechLang = "id-ID",
  initialTranscriptionModel = "",
}: HomePromptSectionProps) {
  const router = useRouter();
  const { toast } = useToast();

  const [promptText, setPromptText] = React.useState("");
  const [draftLoaded, setDraftLoaded] = React.useState(false);

  const [models, setModels] = React.useState<ModelRecord[]>(initialModels);
  const [modelsLoading, setModelsLoading] = React.useState(
    gatewayConfigured && initialModels.length === 0
  );
  const [modelsError, setModelsError] = React.useState<string | null>(null);

  const [selectedModelId, setSelectedModelId] = React.useState<string | null>(
    () => resolveActiveModelId(initialModels, [initialDefaultModelId])
  );

  const [attachments, setAttachments] = React.useState<ClientAttachmentItem[]>(
    []
  );
  const uploadControllersRef = React.useRef<Map<string, AbortController>>(
    new Map()
  );

  const [videoDialogOpen, setVideoDialogOpen] = React.useState(false);
  const [videoDialogKey, setVideoDialogKey] = React.useState(0);
  const [videoFile, setVideoFile] = React.useState<File | null>(null);
  const [videoDefaultFrameCount, setVideoDefaultFrameCount] = React.useState(
    () => clampFrameCount(initialFrameCount)
  );
  const [speechLang, setSpeechLang] = React.useState(initialSpeechLang);
  const [transcriptionModel, setTranscriptionModel] = React.useState(
    initialTranscriptionModel
  );
  const [videoPhase, setVideoPhase] =
    React.useState<FrameExtractDialogPhase>("configure");
  const videoPhaseRef = React.useRef<FrameExtractDialogPhase>("configure");
  const updateVideoPhase = React.useCallback((next: FrameExtractDialogPhase) => {
    videoPhaseRef.current = next;
    setVideoPhase(next);
  }, []);
  const [videoProgress, setVideoProgress] =
    React.useState<VideoFrameProgress | null>(null);
  const [videoError, setVideoError] = React.useState<string | null>(null);
  const videoAbortRef = React.useRef<AbortController | null>(null);

  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    const controllers = uploadControllersRef.current;
    return () => {
      mountedRef.current = false;
      for (const controller of controllers.values()) {
        controller.abort();
      }
      controllers.clear();
      videoAbortRef.current?.abort();
      videoAbortRef.current = null;
    };
  }, []);

  const activeModel = React.useMemo(
    () => models.find((model) => model.id === selectedModelId) ?? null,
    [models, selectedModelId]
  );
  const modelSupportsImage = activeModel?.supportsImage ?? false;

  // Muat draf tersimpan dari localStorage saat komponen aktif di browser
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!mountedRef.current) {
        return;
      }
      const saved = readPromptDraft(HOME_DRAFT_SCOPE);
      if (saved) {
        setPromptText(saved);
      }
      setDraftLoaded(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  // Simpan draf otomatis ke localStorage dengan debounce 500 ms
  React.useEffect(() => {
    if (!draftLoaded) {
      return;
    }
    const timer = window.setTimeout(() => {
      writePromptDraft(HOME_DRAFT_SCOPE, promptText);
    }, PROMPT_DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [promptText, draftLoaded]);

  // Segarkan pengaturan suara saat jendela kembali aktif agar perubahan Pengaturan berlaku tanpa reload (FR-08).
  React.useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const handleFocus = () => {
      void getSettings()
        .then((settings) => {
          if (!mountedRef.current) {
            return;
          }
          setSpeechLang(settings.general.speechLang);
          setTranscriptionModel(settings.general.transcriptionModel);
          setVideoDefaultFrameCount(clampFrameCount(settings.general.frameCount));
        })
        .catch(() => {
          // Pertahankan nilai terakhir bila penyegaran gagal.
        });
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, []);

  const retryLoadModels = React.useCallback(async () => {
    if (!gatewayConfigured) {
      return;
    }
    setModelsLoading(true);
    setModelsError(null);
    try {
      const response = await listModels();
      if (!mountedRef.current) {
        return;
      }
      setModels(response.models);
      setSelectedModelId((current) =>
        resolveActiveModelId(response.models, [
          current,
          response.defaultModelId,
          initialDefaultModelId,
        ])
      );
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        router.push("/login");
        return;
      }
      setModelsError(
        error instanceof ApiClientError
          ? error.message
          : STRINGS.modelCombobox.errorTitle
      );
    } finally {
      if (mountedRef.current) {
        setModelsLoading(false);
      }
    }
  }, [gatewayConfigured, initialDefaultModelId, router]);

  // Bila gateway sudah diatur tetapi cache model kosong, muat daftar dari server
  React.useEffect(() => {
    if (!gatewayConfigured || initialModels.length > 0) {
      return;
    }
    let cancelled = false;

    listModels()
      .then((response) => {
        if (cancelled || !mountedRef.current) {
          return;
        }
        setModels(response.models);
        setSelectedModelId((current) =>
          resolveActiveModelId(response.models, [
            current,
            response.defaultModelId,
            initialDefaultModelId,
          ])
        );
      })
      .catch((error: unknown) => {
        if (cancelled || !mountedRef.current) {
          return;
        }
        if (error instanceof ApiClientError && error.status === 401) {
          router.push("/login");
          return;
        }
        setModelsError(
          error instanceof ApiClientError
            ? error.message
            : STRINGS.modelCombobox.errorTitle
        );
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) {
          setModelsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [gatewayConfigured, initialModels.length, initialDefaultModelId, router]);

  const handleModelChange = (modelId: string) => {
    setSelectedModelId(modelId);
    if (submitError) {
      setSubmitError(null);
    }
    void updateSettings({ defaultModelId: modelId }).catch(() => {
      // Pemilihan lokal tetap berlaku bila penyimpanan preferensi gagal.
    });
  };

  const handlePromptChange = (nextValue: string) => {
    setPromptText(nextValue);
    if (submitError) {
      setSubmitError(null);
    }
  };

  const handleVideoSelected = React.useCallback(
    (file: File) => {
      if (submitError) {
        setSubmitError(null);
      }

      if (!modelSupportsImage) {
        toast({
          title: STRINGS.attachments.textOnlyError,
          description: file.name,
          variant: "warning",
        });
        return;
      }

      const activeSlots = countLogicalAttachmentSlots(attachments);
      if (activeSlots >= ATTACHMENT_LIMITS.maxPerMessage) {
        toast({
          title: STRINGS.attachments.maxCountError(
            ATTACHMENT_LIMITS.maxPerMessage
          ),
          variant: "warning",
        });
        return;
      }

      setVideoFile(file);
      updateVideoPhase("configure");
      setVideoProgress(null);
      setVideoError(null);
      setVideoDialogKey((prev) => prev + 1);
      setVideoDialogOpen(true);

      // Segarkan default jumlah frame dari Pengaturan agar perubahan berlaku tanpa reload (FR-08).
      void getSettings()
        .then((settings) => {
          if (!mountedRef.current || videoPhaseRef.current !== "configure") {
            return;
          }
          const latest = clampFrameCount(settings.general.frameCount);
          setVideoDefaultFrameCount(latest);
          setVideoDialogKey((prev) => prev + 1);
        })
        .catch(() => {
          // Pertahankan nilai default terakhir bila gagal menyegarkan.
        });
    },
    [attachments, modelSupportsImage, submitError, toast, updateVideoPhase]
  );

  const handleVideoDialogClose = React.useCallback(() => {
    if (videoPhase === "processing" || videoPhase === "cancelling") {
      return;
    }
    setVideoDialogOpen(false);
    setVideoFile(null);
    setVideoProgress(null);
    setVideoError(null);
    updateVideoPhase("configure");
  }, [updateVideoPhase, videoPhase]);

  const handleVideoExtractCancel = React.useCallback(() => {
    const controller = videoAbortRef.current;
    if (controller && !controller.signal.aborted) {
      updateVideoPhase("cancelling");
      controller.abort();
    }
  }, [updateVideoPhase]);

  const handleVideoExtractConfirm = React.useCallback(
    async (frameCount: number) => {
      if (!videoFile || videoAbortRef.current) {
        return;
      }

      const controller = new AbortController();
      videoAbortRef.current = controller;
      updateVideoPhase("processing");
      setVideoProgress(null);
      setVideoError(null);

      const frameGroup = createLocalId();
      const uploadedIds: string[] = [];
      const uploadedItems: ClientAttachmentItem[] = [];

      const cleanupUploadedFrames = async () => {
        if (uploadedIds.length === 0) {
          return;
        }
        await Promise.allSettled(
          uploadedIds.map((id) => deleteAttachment(id))
        );
      };

      try {
        await extractVideoFrames({
          file: videoFile,
          count: frameCount,
          signal: controller.signal,
          onProgress: (progress) => {
            if (!mountedRef.current || controller.signal.aborted) {
              return;
            }
            setVideoProgress(progress);
          },
          onFrame: async (frame) => {
            const response = await uploadAttachment({
              file: frame.file,
              modelId: selectedModelId,
              frameGroup,
              frameLabel: frame.label,
              signal: controller.signal,
            });
            const uploaded = response.attachment;
            uploadedIds.push(uploaded.id);
            uploadedItems.push({
              localId: createLocalId(),
              id: uploaded.id,
              kind: uploaded.kind,
              filename: uploaded.filename,
              sizeBytes: uploaded.size_bytes,
              tokenEstimate: uploaded.token_estimate,
              truncated: uploaded.truncated,
              thumbUrl: uploaded.thumb_url,
              frameGroup: uploaded.frame_group ?? frameGroup,
              frameLabel: uploaded.frame_label ?? frame.label,
              status: "ready",
              error: null,
            });
          },
        });

        if (controller.signal.aborted) {
          await cleanupUploadedFrames();
          if (mountedRef.current) {
            setVideoDialogOpen(false);
            setVideoFile(null);
            setVideoProgress(null);
            updateVideoPhase("configure");
            toast({
              title: STRINGS.videoFrames.cancelledToast,
              variant: "info",
            });
          }
          return;
        }

        if (mountedRef.current) {
          setAttachments((prev) => [...prev, ...uploadedItems]);
          setVideoDialogOpen(false);
          setVideoFile(null);
          setVideoProgress(null);
          updateVideoPhase("configure");
          toast({
            title: STRINGS.videoFrames.successToast(uploadedItems.length),
            variant: "success",
          });
        }
      } catch (error) {
        const wasAborted =
          controller.signal.aborted ||
          (error instanceof VideoFrameError && error.code === "ABORTED");

        await cleanupUploadedFrames();

        if (!mountedRef.current) {
          return;
        }

        if (wasAborted) {
          setVideoDialogOpen(false);
          setVideoFile(null);
          setVideoProgress(null);
          setVideoError(null);
          updateVideoPhase("configure");
          toast({
            title: STRINGS.videoFrames.cancelledToast,
            variant: "info",
          });
          return;
        }

        if (error instanceof ApiClientError && error.status === 401) {
          setVideoDialogOpen(false);
          router.push("/login");
          return;
        }

        const message =
          error instanceof VideoFrameError || error instanceof ApiClientError
            ? error.message
            : STRINGS.videoFrames.unsupportedCodecError;

        setVideoError(message);
        updateVideoPhase("error");
      } finally {
        if (videoAbortRef.current === controller) {
          videoAbortRef.current = null;
        }
      }
    },
    [router, selectedModelId, toast, updateVideoPhase, videoFile]
  );

  const handleFilesSelected = React.useCallback(
    (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      if (submitError) {
        setSubmitError(null);
      }

      const videoFiles = files.filter((file) => isVideoFile(file));
      const nonVideoFiles = files.filter((file) => !isVideoFile(file));

      if (videoFiles[0]) {
        handleVideoSelected(videoFiles[0]);
      }

      if (nonVideoFiles.length === 0) {
        return;
      }

      const activeCount = countLogicalAttachmentSlots(attachments);
      const remainingSlots = ATTACHMENT_LIMITS.maxPerMessage - activeCount;

      if (remainingSlots <= 0) {
        toast({
          title: STRINGS.attachments.maxCountError(
            ATTACHMENT_LIMITS.maxPerMessage
          ),
          variant: "warning",
        });
        return;
      }

      const selectedFiles = nonVideoFiles.slice(0, remainingSlots);
      if (nonVideoFiles.length > remainingSlots) {
        toast({
          title: STRINGS.attachments.maxCountError(
            ATTACHMENT_LIMITS.maxPerMessage
          ),
          variant: "warning",
        });
      }

      for (const file of selectedFiles) {
        const isImage = isLikelyImageFile(file);
        if (isImage && !modelSupportsImage) {
          toast({
            title: STRINGS.attachments.textOnlyError,
            description: file.name,
            variant: "warning",
          });
          continue;
        }

        const localId = createLocalId();
        const placeholder: ClientAttachmentItem = {
          localId,
          id: null,
          kind: isImage ? "image" : "document",
          filename: file.name || "lampiran",
          sizeBytes: file.size,
          tokenEstimate: 0,
          truncated: false,
          thumbUrl: null,
          status: "uploading",
          error: null,
        };

        setAttachments((prev) => [...prev, placeholder]);

        const controller = new AbortController();
        uploadControllersRef.current.set(localId, controller);

        void uploadAttachment({
          file,
          modelId: selectedModelId,
          signal: controller.signal,
        })
          .then((response) => {
            uploadControllersRef.current.delete(localId);
            if (!mountedRef.current) {
              return;
            }
            const uploaded = response.attachment;
            setAttachments((prev) =>
              prev.map((item) =>
                item.localId === localId
                  ? {
                      localId,
                      id: uploaded.id,
                      kind: uploaded.kind,
                      filename: uploaded.filename,
                      sizeBytes: uploaded.size_bytes,
                      tokenEstimate: uploaded.token_estimate,
                      truncated: uploaded.truncated,
                      thumbUrl: uploaded.thumb_url,
                      status: "ready",
                      error: null,
                    }
                  : item
              )
            );
          })
          .catch((error: unknown) => {
            uploadControllersRef.current.delete(localId);
            if (controller.signal.aborted || !mountedRef.current) {
              return;
            }
            if (error instanceof ApiClientError && error.status === 401) {
              router.push("/login");
              return;
            }
            const message =
              error instanceof ApiClientError
                ? error.message
                : STRINGS.attachments.uploadError;

            setAttachments((prev) =>
              prev.map((item) =>
                item.localId === localId
                  ? {
                      ...item,
                      status: "error",
                      error: message,
                    }
                  : item
              )
            );
            toast({
              title: STRINGS.attachments.uploadError,
              description: message,
              variant: "error",
            });
          });
      }
    },
    [
      attachments,
      handleVideoSelected,
      modelSupportsImage,
      router,
      selectedModelId,
      submitError,
      toast,
    ]
  );

  const handleRemoveAttachment = React.useCallback(
    (localId: string) => {
      const controller = uploadControllersRef.current.get(localId);
      if (controller) {
        controller.abort();
        uploadControllersRef.current.delete(localId);
      }

      const target = attachments.find((item) => item.localId === localId);
      setAttachments((prev) => prev.filter((item) => item.localId !== localId));
      if (submitError) {
        setSubmitError(null);
      }

      if (target?.id) {
        void deleteAttachment(target.id).catch((error: unknown) => {
          if (!mountedRef.current) {
            return;
          }
          if (error instanceof ApiClientError && error.status === 401) {
            router.push("/login");
            return;
          }
          toast({
            title: STRINGS.attachments.deleteError,
            description:
              error instanceof ApiClientError ? error.message : undefined,
            variant: "error",
          });
        });
      }
    },
    [attachments, router, submitError, toast]
  );

  const handleRemoveFrameGroup = React.useCallback(
    (frameGroup: string) => {
      const targets = attachments.filter(
        (item) => item.frameGroup === frameGroup
      );
      if (targets.length === 0) {
        return;
      }

      for (const target of targets) {
        const controller = uploadControllersRef.current.get(target.localId);
        if (controller) {
          controller.abort();
          uploadControllersRef.current.delete(target.localId);
        }
      }

      setAttachments((prev) =>
        prev.filter((item) => item.frameGroup !== frameGroup)
      );
      if (submitError) {
        setSubmitError(null);
      }

      const uploadedIds = targets
        .map((item) => item.id)
        .filter((id): id is string => id !== null);

      if (uploadedIds.length > 0) {
        void Promise.allSettled(
          uploadedIds.map((id) => deleteAttachment(id))
        ).then((results) => {
          if (!mountedRef.current) {
            return;
          }
          const failed = results.find((res) => res.status === "rejected");
          if (failed && failed.status === "rejected") {
            const error: unknown = failed.reason;
            if (error instanceof ApiClientError && error.status === 401) {
              router.push("/login");
              return;
            }
            toast({
              title: STRINGS.attachments.deleteError,
              description:
                error instanceof ApiClientError ? error.message : undefined,
              variant: "error",
            });
          }
        });
      }
    },
    [attachments, router, submitError, toast]
  );

  const handleSubmit = async () => {
    if (!gatewayConfigured || submitting) {
      return;
    }

    const readyAttachments = attachments.filter(
      (item) => item.status === "ready" && item.id !== null
    );
    const hasUploading = attachments.some((item) => item.status === "uploading");
    if (hasUploading) {
      return;
    }

    const hasReadyImage = readyAttachments.some(
      (item) => item.kind === "image" || item.kind === "frame"
    );
    if (hasReadyImage && !modelSupportsImage) {
      setSubmitError(STRINGS.attachments.imageBlockedByModelError);
      return;
    }

    const trimmed = promptText.trim();
    if (!trimmed && readyAttachments.length === 0) {
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await createProjectFromPrompt({
        text: promptText,
        attachmentIds: readyAttachments
          .map((item) => item.id)
          .filter((id): id is string => id !== null),
        modelId: selectedModelId,
      });
      clearPromptDraft(HOME_DRAFT_SCOPE);
      setAttachments([]);
      router.push(`/project/${encodeURIComponent(result.projectId)}`);
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        router.push("/login");
        return;
      }
      const message =
        error instanceof ApiClientError
          ? error.fieldErrors?.text?.[0] ?? error.message
          : STRINGS.home.submitError;
      setSubmitError(message);
      setSubmitting(false);
    }
  };

  return (
    <div className="flex w-full max-w-prompt flex-col items-center gap-6">
      <h1 className="text-center text-greeting-sm font-semibold tracking-tight text-text sm:text-greeting">
        {STRINGS.home.greeting}
      </h1>

      {!gatewayConfigured ? (
        <Banner
          variant="warning"
          className="w-full"
          action={
            <Button variant="secondary" size="sm" asChild>
              <Link href="/settings">{STRINGS.home.gatewayBannerLink}</Link>
            </Button>
          }
        >
          <div className="flex flex-col gap-1">
            <span className="font-medium text-text">
              {STRINGS.home.gatewayBannerTitle}
            </span>
            <span className="text-xs text-text-muted">
              {STRINGS.home.gatewayBannerDescription}
            </span>
          </div>
        </Banner>
      ) : null}

      <PromptBox
        value={promptText}
        onChange={handlePromptChange}
        onSubmit={() => {
          void handleSubmit();
        }}
        models={models}
        selectedModelId={selectedModelId}
        onModelChange={handleModelChange}
        modelsLoading={modelsLoading}
        modelsError={modelsError}
        onRetryModels={() => {
          void retryLoadModels();
        }}
        attachments={attachments}
        onFilesSelected={handleFilesSelected}
        onVideoSelected={handleVideoSelected}
        onRemoveAttachment={handleRemoveAttachment}
        onRemoveFrameGroup={handleRemoveFrameGroup}
        gatewayConfigured={gatewayConfigured}
        speechLang={speechLang}
        transcriptionModel={transcriptionModel}
        onUnauthorized={() => {
          router.push("/login");
        }}
        submitting={submitting}
        error={submitError}
        variant="home"
        autoFocus={gatewayConfigured}
      />

      <FrameExtractDialog
        key={`${videoDialogKey}-${videoDefaultFrameCount}`}
        open={videoDialogOpen}
        file={videoFile}
        defaultFrameCount={videoDefaultFrameCount}
        phase={videoPhase}
        progress={videoProgress}
        errorMessage={videoError}
        onConfirm={(count) => {
          void handleVideoExtractConfirm(count);
        }}
        onCancel={handleVideoExtractCancel}
        onClose={handleVideoDialogClose}
      />
    </div>
  );
}
