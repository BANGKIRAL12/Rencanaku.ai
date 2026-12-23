"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import { Package } from "lucide-react";
import {
  FrameExtractDialog,
  PromptBox,
  type FrameExtractDialogPhase,
} from "@/components/prompt-box";
import { AppShell } from "@/components/sidebar/app-shell";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  ApiClientError,
  cancelProjectRun,
  deleteAttachment,
  getProject,
  getSettings,
  listModels,
  runProjectAction,
  updateSettings,
  uploadAttachment,
} from "@/lib/api-client";
import {
  createRencanakuChatTransport,
  type ChatTransportErrorPayload,
  type WorkspaceUIMessage,
} from "@/lib/chat-transport";
import { buildHeaderTokenDisplay } from "@/lib/header-token-display";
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
import { resolveStageForCardType } from "@/types/actions";
import {
  ATTACHMENT_LIMITS,
  type ClientAttachmentItem,
} from "@/types/attachments";
import type { ModelRecord } from "@/types/models";
import type {
  ChatMessageRecord,
  ErrorCardPayload,
  ProjectRecord,
  ProjectStage,
  ProjectTokenStats,
} from "@/types/project";
import {
  ChatThread,
  type StageScrollRequest,
  type ThreadMessageItem,
} from "./chat-thread";
import { EditableProjectTitle } from "./editable-project-title";
import { StageIndicator } from "./stage-indicator";

export interface WorkspaceViewProps {
  initialProject: ProjectRecord;
  initialMessages: ChatMessageRecord[];
  initialTokenStats: ProjectTokenStats;
  gatewayConfigured: boolean;
  initialModels: ModelRecord[];
  initialDefaultModelId: string | null;
  initialFrameCount?: number;
  initialSpeechLang?: string;
  initialTranscriptionModel?: string;
  initialShowCost?: boolean;
}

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

function parseErrorPayload(raw: string | null): ErrorCardPayload | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const rec = parsed as Record<string, unknown>;
      if (typeof rec.code === "string" && typeof rec.message === "string") {
        return {
          code: rec.code,
          message: rec.message,
          ...(typeof rec.interruptedText === "string"
            ? { interruptedText: rec.interruptedText }
            : {}),
        };
      }
    }
  } catch {
    // Abaikan payload rusak.
  }
  return null;
}

function dbMessageToUiMessage(msg: ChatMessageRecord): WorkspaceUIMessage {
  const isErrorCard = msg.kind === "card" && msg.card_type === "error";
  const parsedError = isErrorCard ? parseErrorPayload(msg.payload_json) : null;
  const textContent = isErrorCard
    ? (parsedError?.interruptedText ?? "")
    : msg.content_md;

  return {
    id: msg.id,
    role: msg.role,
    parts: textContent ? [{ type: "text", text: textContent }] : [],
    metadata: {
      dbId: msg.id,
      seq: msg.seq,
      kind: msg.kind,
      cardType: msg.card_type,
      payloadJson: msg.payload_json,
      stateJson: msg.state_json,
      interrupted: msg.interrupted === 1,
      superseded: msg.superseded === 1,
      errorCode: parsedError?.code ?? (isErrorCard ? "INTERNAL" : undefined),
      errorMessage:
        parsedError?.message ?? (isErrorCard ? msg.content_md : undefined),
      attachments: msg.attachments,
      createdAt: msg.created_at,
    },
  };
}

function dbMessagesToVisibleUiMessages(
  records: ReadonlyArray<ChatMessageRecord>
): WorkspaceUIMessage[] {
  return records
    .filter(
      (msg) =>
        msg.superseded === 0 || (msg.kind === "card" && msg.card_type !== "error")
    )
    .map((msg) => dbMessageToUiMessage(msg));
}

function extractTextFromUiMessage(msg: WorkspaceUIMessage): string {
  return msg.parts
    .filter((part): part is { type: "text"; text: string } => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export function WorkspaceView({
  initialProject,
  initialMessages,
  initialTokenStats,
  gatewayConfigured,
  initialModels,
  initialDefaultModelId,
  initialFrameCount = ATTACHMENT_LIMITS.defaultFramesPerVideo,
  initialSpeechLang = "id-ID",
  initialTranscriptionModel = "",
  initialShowCost = false,
}: WorkspaceViewProps) {
  const router = useRouter();
  const { toast } = useToast();
  const projectId = initialProject.id;

  const [project, setProject] = React.useState<ProjectRecord>(initialProject);
  const [tokenStats, setTokenStats] =
    React.useState<ProjectTokenStats>(initialTokenStats);

  const [promptText, setPromptText] = React.useState("");
  const [draftLoaded, setDraftLoaded] = React.useState(false);

  const [models, setModels] = React.useState<ModelRecord[]>(initialModels);
  const [modelsLoading, setModelsLoading] = React.useState(
    gatewayConfigured && initialModels.length === 0
  );
  const [modelsError, setModelsError] = React.useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] = React.useState<string | null>(
    () =>
      resolveActiveModelId(initialModels, [
        initialProject.model_id,
        initialDefaultModelId,
      ])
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
  const [showCost, setShowCost] = React.useState(initialShowCost);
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

  const [streamError, setStreamError] =
    React.useState<ChatTransportErrorPayload | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [isActionPending, setIsActionPending] = React.useState(false);
  const [progressLabel, setProgressLabel] = React.useState<string | null>(null);
  const [scrollRequest, setScrollRequest] =
    React.useState<StageScrollRequest | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = React.useState("");

  const mountedRef = React.useRef(true);
  const autoResumedRef = React.useRef(false);
  const userStoppedRef = React.useRef(false);
  const titleRefreshTimerRef = React.useRef<number | null>(null);
  const initialTitleRef = React.useRef(initialProject.title);
  const promptTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

  const initialUiMessages = React.useMemo(
    () => dbMessagesToVisibleUiMessages(initialMessages),
    [initialMessages]
  );

  const transport = React.useMemo(
    () =>
      createRencanakuChatTransport({
        projectId,
        onUnauthorized: () => {
          router.push("/login");
        },
        onUsage: (usage) => {
          setTokenStats((prev) => ({
            totalTokens: prev.totalTokens + usage.in + usage.out,
            tokensIn: prev.tokensIn + usage.in,
            tokensOut: prev.tokensOut + usage.out,
            estimated: prev.estimated || usage.estimated,
            costEstimate: prev.costEstimate,
          }));
        },
        onProgress: (progress) => {
          setProgressLabel(
            progress.total > 1
              ? `${progress.label} (${progress.step}/${progress.total})`
              : progress.label
          );
        },
        onErrorEvent: (errPayload) => {
          setProgressLabel(null);
          setStreamError(errPayload);
          setLiveAnnouncement(STRINGS.chat.errorAnnouncement(errPayload.message));
        },
      }),
    [projectId, router]
  );

  const {
    messages: uiMessages,
    setMessages: setUiMessages,
    sendMessage,
    regenerate,
    stop,
    status,
    clearError,
  } = useChat<WorkspaceUIMessage>({
    id: projectId,
    messages: initialUiMessages,
    transport,
    onFinish: ({ isAbort }) => {
      if (!mountedRef.current) {
        return;
      }
      setProgressLabel(null);

      if (isAbort || userStoppedRef.current) {
        setLiveAnnouncement(STRINGS.chat.stoppedAnnouncement);
        return;
      }
      setLiveAnnouncement(STRINGS.chat.writingFinishedAnnouncement);

      // Segarkan status proyek segera agar transisi tahap oleh Router dan kartu baru langsung tampak.
      void getProject(projectId)
        .then((detail) => {
          if (!mountedRef.current) {
            return;
          }
          let stageChanged = false;
          setProject((prev) => {
            if (prev.stage !== detail.project.stage) {
              stageChanged = true;
              setLiveAnnouncement(
                STRINGS.project.stageAdvancedAnnouncement(
                  STRINGS.project.stages[detail.project.stage]
                )
              );
            }
            return detail.project;
          });
          setUiMessages((prev) => {
            if (
              stageChanged ||
              detail.project.stage === "fitur" ||
              detail.project.stage === "stack" ||
              detail.project.stage === "verifikasi"
            ) {
              return dbMessagesToVisibleUiMessages(detail.messages);
            }
            const nextVisible = dbMessagesToVisibleUiMessages(detail.messages);
            const prevCards = prev
              .filter((m) => m.metadata?.kind === "card" && m.metadata?.cardType !== "error")
              .map((m) => `${m.id}:${m.metadata?.superseded ? 1 : 0}`)
              .join(",");
            const nextCards = nextVisible
              .filter((m) => m.metadata?.kind === "card" && m.metadata?.cardType !== "error")
              .map((m) => `${m.id}:${m.metadata?.superseded ? 1 : 0}`)
              .join(",");
            return prevCards !== nextCards ? nextVisible : prev;
          });
          if (detail.tokenStats) {
            setTokenStats(detail.tokenStats);
          }
        })
        .catch(() => {
          // Pertahankan state lokal bila gagal menyegarkan.
        });

      // Segarkan judul proyek sekali setelah pesan pertama selesai agar judul otomatis tampil.
      if (
        titleRefreshTimerRef.current === null &&
        project.title === initialTitleRef.current
      ) {
        titleRefreshTimerRef.current = window.setTimeout(() => {
          titleRefreshTimerRef.current = null;
          void getProject(projectId)
            .then((detail) => {
              if (!mountedRef.current) {
                return;
              }
              setProject(detail.project);
              if (detail.tokenStats) {
                setTokenStats(detail.tokenStats);
              }
            })
            .catch(() => {
              // Pertahankan judul lokal bila gagal menyegarkan.
            });
        }, 2500);
      }
    },
    onError: (err) => {
      if (!mountedRef.current) {
        return;
      }
      if (userStoppedRef.current) {
        return;
      }
      setStreamError((prev) => {
        if (prev) {
          return prev;
        }
        const parsed = parseErrorPayload(err.message);
        if (parsed) {
          return parsed;
        }
        return {
          code: "INTERNAL",
          message: err.message || STRINGS.chat.errorTitle,
        };
      });
    },
  });

  const isStreaming = status === "submitted" || status === "streaming";

  const syncFromServer = React.useCallback(async () => {
    try {
      const detail = await getProject(projectId);
      if (!mountedRef.current) {
        return;
      }
      setProject(detail.project);
      setUiMessages(dbMessagesToVisibleUiMessages(detail.messages));
      if (detail.tokenStats) {
        setTokenStats(detail.tokenStats);
      }
      setStreamError(null);
    } catch {
      // Abaikan jika sinkronisasi sementara gagal.
    }
  }, [projectId, setUiMessages]);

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
      if (titleRefreshTimerRef.current !== null) {
        window.clearTimeout(titleRefreshTimerRef.current);
        titleRefreshTimerRef.current = null;
      }
    };
  }, []);

  // Muat draf prompt proyek dari localStorage.
  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!mountedRef.current) {
        return;
      }
      const saved = readPromptDraft(projectId);
      if (saved) {
        setPromptText(saved);
      }
      setDraftLoaded(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [projectId]);

  // Simpan draf prompt proyek dengan debounce 500 ms.
  React.useEffect(() => {
    if (!draftLoaded) {
      return;
    }
    const timer = window.setTimeout(() => {
      writePromptDraft(projectId, promptText);
    }, PROMPT_DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [projectId, promptText, draftLoaded]);

  // Segarkan pengaturan suara saat jendela kembali aktif.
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
          setShowCost(settings.general.showCost);
        })
        .catch(() => {
          // Pertahankan nilai terakhir.
        });
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, []);

  // Muat model bila gateway aktif tetapi cache kosong.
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
            initialProject.model_id,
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
  }, [
    gatewayConfigured,
    initialDefaultModelId,
    initialModels.length,
    initialProject.model_id,
    router,
  ]);

  // Dari beranda: otomatis panggil chat dengan resume: true bila pesan terakhir adalah pesan pengguna tanpa balasan.
  React.useEffect(() => {
    if (autoResumedRef.current || !gatewayConfigured) {
      return;
    }
    const visibleInitial = initialMessages.filter((m) => m.superseded === 0);
    const last = visibleInitial[visibleInitial.length - 1];
    if (!last || last.role !== "user") {
      return;
    }

    const activeModel =
      resolveActiveModelId(initialModels, [
        initialProject.model_id,
        initialDefaultModelId,
      ]) ?? initialProject.model_id;

    if (!activeModel) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (autoResumedRef.current || !mountedRef.current) {
        return;
      }
      autoResumedRef.current = true;
      userStoppedRef.current = false;
      setStreamError(null);
      setLiveAnnouncement(STRINGS.chat.writing);

      void regenerate({
        body: {
          resume: true,
          modelId: activeModel,
        },
      });
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    gatewayConfigured,
    initialDefaultModelId,
    initialMessages,
    initialModels,
    initialProject.model_id,
    regenerate,
  ]);

  const activeModel = React.useMemo(
    () => models.find((model) => model.id === selectedModelId) ?? null,
    [models, selectedModelId]
  );
  const modelSupportsImage = activeModel?.supportsImage ?? false;

  const headerTokenDisplay = React.useMemo(
    () =>
      buildHeaderTokenDisplay({
        totalTokens: tokenStats.totalTokens,
        tokensIn: tokenStats.tokensIn,
        tokensOut: tokenStats.tokensOut,
        estimated: tokenStats.estimated,
        showCost,
        priceIn: activeModel?.priceIn ?? null,
        priceOut: activeModel?.priceOut ?? null,
      }),
    [
      activeModel?.priceIn,
      activeModel?.priceOut,
      showCost,
      tokenStats.estimated,
      tokenStats.tokensIn,
      tokenStats.tokensOut,
      tokenStats.totalTokens,
    ]
  );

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
          project.model_id,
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
  }, [gatewayConfigured, initialDefaultModelId, project.model_id, router]);

  const handleModelChange = (modelId: string) => {
    setSelectedModelId(modelId);
    if (submitError) {
      setSubmitError(null);
    }
    void updateSettings({ defaultModelId: modelId }).catch(() => {
      // Pemilihan lokal tetap berlaku.
    });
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

      void getSettings()
        .then((settings) => {
          if (!mountedRef.current || videoPhaseRef.current !== "configure") {
            return;
          }
          setVideoDefaultFrameCount(clampFrameCount(settings.general.frameCount));
          setVideoDialogKey((prev) => prev + 1);
        })
        .catch(() => {});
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
                  ? { ...item, status: "error", error: message }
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
      if (target?.id) {
        void deleteAttachment(target.id).catch(() => {});
      }
    },
    [attachments]
  );

  const handleRemoveFrameGroup = React.useCallback(
    (frameGroup: string) => {
      const targets = attachments.filter(
        (item) => item.frameGroup === frameGroup
      );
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
      for (const target of targets) {
        if (target.id) {
          void deleteAttachment(target.id).catch(() => {});
        }
      }
    },
    [attachments]
  );

  const handleSend = () => {
    if (!gatewayConfigured || isStreaming || isActionPending) {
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

    const attachmentIds = readyAttachments
      .map((item) => item.id)
      .filter((id): id is string => id !== null);

    const attachmentMetas = readyAttachments.map((item) => ({
      id: item.id as string,
      kind: item.kind,
      filename: item.filename,
      mime: item.kind === "image" || item.kind === "frame" ? "image/webp" : "text/plain",
      size_bytes: item.sizeBytes,
      truncated: item.truncated,
      frame_group: item.frameGroup ?? null,
      frame_label: item.frameLabel ?? null,
      token_estimate: item.tokenEstimate,
      thumb_url: item.thumbUrl,
    }));

    const outgoingText = promptText;
    userStoppedRef.current = false;
    setSubmitError(null);
    setStreamError(null);
    clearError();
    setPromptText("");
    setAttachments([]);
    clearPromptDraft(projectId);
    setLiveAnnouncement(STRINGS.chat.writing);

    void sendMessage(
      {
        text: outgoingText,
        metadata: {
          attachments: attachmentMetas,
        },
      },
      {
        body: {
          text: outgoingText,
          attachmentIds,
          modelId: selectedModelId ?? project.model_id ?? undefined,
        },
      }
    );
  };

  const handleStop = () => {
    userStoppedRef.current = true;
    setLiveAnnouncement(STRINGS.chat.stoppedAnnouncement);

    // Tandai segera pada tampilan agar transisi mulus sebelum sinkronisasi server selesai.
    setUiMessages((prev) => {
      const next = [...prev];
      const lastIndex = next.length - 1;
      const last = next[lastIndex];
      if (last && last.role === "assistant") {
        next[lastIndex] = {
          ...last,
          metadata: {
            ...last.metadata,
            interrupted: true,
          },
        };
      }
      return next;
    });

    void stop();
    void cancelProjectRun(projectId)
      .catch(() => {
        toast({
          title: STRINGS.chat.cancelError,
          variant: "error",
        });
      })
      .finally(() => {
        window.setTimeout(() => {
          void syncFromServer();
        }, 180);
      });
  };

  const handleRetry = () => {
    if (!gatewayConfigured || isStreaming || isActionPending) {
      return;
    }

    const activeModelId =
      selectedModelId ?? project.model_id ?? initialDefaultModelId;
    if (!activeModelId) {
      return;
    }

    userStoppedRef.current = false;
    setStreamError(null);
    clearError();
    setLiveAnnouncement(STRINGS.chat.writing);

    void regenerate({
      body: {
        resume: true,
        modelId: activeModelId,
      },
    });
  };

  const handleProceedToFeatures = React.useCallback(async () => {
    if (isStreaming || isActionPending || project.stage !== "analisis") {
      return;
    }
    setIsActionPending(true);
    setProgressLabel(STRINGS.featureCard.loadingDefaultLabel);
    setStreamError(null);
    try {
      await runProjectAction(
        projectId,
        { action: "proceed" },
        {
          onProgress: (progress) => {
            if (!mountedRef.current) {
              return;
            }
            setProgressLabel(
              progress.total > 1
                ? `${progress.label} (${progress.step}/${progress.total})`
                : progress.label
            );
          },
        }
      );
      await syncFromServer();
      if (mountedRef.current) {
        setLiveAnnouncement(
          STRINGS.project.stageAdvancedAnnouncement(STRINGS.project.stages.fitur)
        );
      }
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        router.push("/login");
        return;
      }
      if (error instanceof ApiClientError && error.status === 409) {
        await syncFromServer();
      }
      toast({
        title:
          error instanceof ApiClientError
            ? error.message
            : STRINGS.chat.actionError,
        variant: "error",
      });
    } finally {
      if (mountedRef.current) {
        setIsActionPending(false);
        setProgressLabel(null);
      }
    }
  }, [
    isActionPending,
    isStreaming,
    project.stage,
    projectId,
    router,
    syncFromServer,
    toast,
  ]);

  const handleFeatureSubmitted = React.useCallback(
    async (_messageId: string, selectedCount: number) => {
      toast({
        title: STRINGS.featureCard.submitSuccessToast(selectedCount),
        variant: "success",
      });
      await syncFromServer();
    },
    [syncFromServer, toast]
  );

  const handleFeaturesConfirmed = React.useCallback(
    async (_messageId: string, totalSelected: number) => {
      toast({
        title: STRINGS.featureFinalCard.confirmSuccessToast(totalSelected),
        variant: "success",
      });
      await syncFromServer();
      if (mountedRef.current) {
        setLiveAnnouncement(
          STRINGS.project.stageAdvancedAnnouncement(STRINGS.project.stages.stack)
        );
      }
    },
    [syncFromServer, toast]
  );

  const handleStackSubmitted = React.useCallback(
    async (_messageId: string, answerCount: number) => {
      toast({
        title: STRINGS.stackWizard.submitSuccessToast(answerCount),
        variant: "success",
      });
      await syncFromServer();
      if (mountedRef.current) {
        setLiveAnnouncement(
          STRINGS.project.stageAdvancedAnnouncement(
            STRINGS.project.stages.verifikasi
          )
        );
      }
    },
    [syncFromServer, toast]
  );

  const handleStackApproved = React.useCallback(
    async (_messageId: string, itemCount: number) => {
      toast({
        title: STRINGS.stackConfirm.approveSuccessToast(itemCount),
        variant: "success",
      });
      await syncFromServer();
      if (mountedRef.current) {
        setLiveAnnouncement(
          STRINGS.project.stageAdvancedAnnouncement(STRINGS.project.stages.style)
        );
      }
    },
    [syncFromServer, toast]
  );

  const handleRetryStackVerification = React.useCallback(async () => {
    toast({
      title: STRINGS.stackConfirm.retrySuccessToast,
      variant: "info",
    });
    await syncFromServer();
  }, [syncFromServer, toast]);

  const handleContinuedUnverifiedStack = React.useCallback(async () => {
    toast({
      title: STRINGS.stackConfirm.continueUnverifiedToast,
      variant: "info",
    });
    await syncFromServer();
  }, [syncFromServer, toast]);

  const handleRequestFeatureEdit = React.useCallback(() => {
    const el = promptTextareaRef.current;
    if (el) {
      el.focus();
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    toast({
      title: STRINGS.featureFinalCard.editAgainHint,
      variant: "info",
    });
  }, [toast]);

  const handleSelectStage = React.useCallback((stage: ProjectStage) => {
    setScrollRequest((prev) => ({
      stage,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const threadMessages = React.useMemo<ThreadMessageItem[]>(() => {
    const anchoredStages = new Set<ProjectStage>();
    const items: ThreadMessageItem[] = uiMessages.map((msg, index) => {
      const isLast = index === uiMessages.length - 1;
      const msgKind = msg.metadata?.kind === "card" ? "card" : "text";
      const isErrorCard =
        msgKind === "card" && msg.metadata?.cardType === "error";
      const text = extractTextFromUiMessage(msg);

      let stageAnchor: ProjectStage | null = null;
      if (msg.role === "assistant" && !isErrorCard) {
        const candidateStage =
          msgKind === "card"
            ? resolveStageForCardType(msg.metadata?.cardType)
            : "analisis";
        if (candidateStage && !anchoredStages.has(candidateStage)) {
          anchoredStages.add(candidateStage);
          stageAnchor = candidateStage;
        }
      }

      return {
        id: msg.id,
        role: msg.role === "user" ? "user" : "assistant",
        content: text,
        kind: msgKind,
        cardType: msg.metadata?.cardType ?? null,
        payloadJson: msg.metadata?.payloadJson ?? null,
        stateJson: msg.metadata?.stateJson ?? null,
        superseded: msg.metadata?.superseded === true,
        stageAnchor,
        isStreaming: isStreaming && isLast && msg.role === "assistant",
        interrupted: msg.metadata?.interrupted === true,
        error: isErrorCard
          ? {
              code: msg.metadata?.errorCode ?? "INTERNAL",
              message:
                msg.metadata?.errorMessage ?? STRINGS.chat.errorTitle,
            }
          : null,
        attachments: msg.metadata?.attachments,
      };
    });

    const willShowFeatureSkeleton =
      (isActionPending && project.stage === "analisis") ||
      (isStreaming &&
        (project.stage === "fitur" ||
          project.stage === "stack" ||
          project.stage === "verifikasi" ||
          progressLabel !== null));

    if (isStreaming && !willShowFeatureSkeleton) {
      const last = items[items.length - 1];
      if (!last || last.role !== "assistant") {
        items.push({
          id: "streaming-placeholder",
          role: "assistant",
          content: "",
          kind: "text",
          isStreaming: true,
        });
      }
    }

    if (streamError && !isStreaming) {
      const last = items[items.length - 1];
      const alreadyShowingError =
        last?.error &&
        last.error.code === streamError.code &&
        last.error.message === streamError.message;

      if (!alreadyShowingError) {
        items.push({
          id: "live-stream-error",
          role: "assistant",
          content: "",
          kind: "card",
          error: {
            code: streamError.code,
            message: streamError.message,
          },
        });
      }
    }

    return items;
  }, [isActionPending, isStreaming, progressLabel, project.stage, streamError, uiMessages]);

  const isRevisingFinalFeatures = React.useMemo(() => {
    if (project.stage !== "fitur") {
      return false;
    }
    return uiMessages.some((msg) => {
      if (msg.metadata?.kind !== "card" || msg.metadata?.superseded === true) {
        return false;
      }
      if (msg.metadata?.cardType === "fitur_final") {
        return true;
      }
      if (msg.metadata?.cardType === "fitur" && msg.metadata?.stateJson) {
        try {
          const parsed = JSON.parse(msg.metadata.stateJson) as Record<
            string,
            unknown
          >;
          return parsed.submitted === true;
        } catch {
          return false;
        }
      }
      return false;
    });
  }, [project.stage, uiMessages]);

  const showStackSkeleton = isStreaming && project.stage === "stack";
  const showStackConfirmSkeleton = isStreaming && project.stage === "verifikasi";
  const showFeatureFinalSkeleton =
    isStreaming && project.stage === "fitur" && isRevisingFinalFeatures;
  const showFeatureSkeleton =
    (isActionPending && project.stage === "analisis") ||
    (isStreaming &&
      !showFeatureFinalSkeleton &&
      !showStackSkeleton &&
      !showStackConfirmSkeleton &&
      (project.stage === "fitur" || progressLabel !== null));

  return (
    <AppShell
      className="h-dvh overflow-hidden"
      headerTitleSlot={
        <EditableProjectTitle
          projectId={projectId}
          title={project.title}
          onTitleChange={(nextTitle) =>
            setProject((prev) => ({ ...prev, title: nextTitle }))
          }
          onUnauthorized={() => router.push("/login")}
        />
      }
      headerActions={
        <div className="flex items-center gap-2 sm:gap-3">
          <span
            className="max-w-36 truncate text-xs font-medium whitespace-nowrap text-text-muted tabular-nums sm:max-w-none"
            aria-label={headerTokenDisplay.label}
            title={headerTokenDisplay.label}
          >
            {headerTokenDisplay.label}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled
            aria-label={STRINGS.header.exportDisabledHint}
          >
            <Package
              className="size-4 shrink-0"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{STRINGS.actions.exportZip}</span>
          </Button>
        </div>
      }
    >
      <StageIndicator
        currentStage={project.stage}
        onSelectStage={handleSelectStage}
      />

      <main className="flex min-h-0 flex-1 flex-col bg-background">
        <ChatThread
          projectId={projectId}
          messages={threadMessages}
          isStreaming={isStreaming}
          liveAnnouncement={liveAnnouncement}
          showProceedButton={project.stage === "analisis" && !isStreaming}
          proceedLoading={isActionPending}
          showFeatureSkeleton={showFeatureSkeleton}
          showFeatureFinalSkeleton={showFeatureFinalSkeleton}
          showStackSkeleton={showStackSkeleton}
          showStackConfirmSkeleton={showStackConfirmSkeleton}
          progressLabel={progressLabel}
          onProceedToFeatures={() => {
            void handleProceedToFeatures();
          }}
          onFeatureSubmitted={handleFeatureSubmitted}
          onFeaturesConfirmed={handleFeaturesConfirmed}
          onStackSubmitted={handleStackSubmitted}
          onStackApproved={handleStackApproved}
          onRetryStackVerification={handleRetryStackVerification}
          onContinuedUnverifiedStack={handleContinuedUnverifiedStack}
          onRequestFeatureEdit={handleRequestFeatureEdit}
          onUnauthorized={() => router.push("/login")}
          scrollRequest={scrollRequest}
          onRetry={handleRetry}
        />

        <div className="pb-safe shrink-0 border-t border-border bg-background px-4 pt-3 pb-4 sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-chat flex-col gap-2">
            {!gatewayConfigured ? (
              <Banner
                variant="warning"
                action={
                  <Button variant="secondary" size="sm" asChild>
                    <Link href="/settings">{STRINGS.home.gatewayBannerLink}</Link>
                  </Button>
                }
              >
                <span className="font-medium text-text">
                  {STRINGS.home.gatewayBannerTitle}
                </span>
              </Banner>
            ) : null}

            <PromptBox
              value={promptText}
              onChange={(nextValue) => {
                setPromptText(nextValue);
                if (submitError) {
                  setSubmitError(null);
                }
              }}
              onSubmit={handleSend}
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
              onUnauthorized={() => router.push("/login")}
              streaming={isStreaming}
              onStop={handleStop}
              error={submitError}
              placeholder={STRINGS.chat.placeholder}
              variant="workspace"
              textareaRef={promptTextareaRef}
            />
          </div>
        </div>
      </main>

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
    </AppShell>
  );
}
