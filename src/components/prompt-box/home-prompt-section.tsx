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
  ATTACHMENT_LIMITS,
  type ClientAttachmentItem,
} from "@/types/attachments";
import type { ModelRecord } from "@/types/models";
import { PromptBox } from "./prompt-box";

export interface HomePromptSectionProps {
  gatewayConfigured: boolean;
  initialModels: ModelRecord[];
  initialDefaultModelId: string | null;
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

  const handleFilesSelected = React.useCallback(
    (files: File[]) => {
      if (files.length === 0) {
        return;
      }
      if (submitError) {
        setSubmitError(null);
      }

      const activeCount = attachments.filter(
        (item) => item.status !== "error"
      ).length;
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

      const selectedFiles = files.slice(0, remainingSlots);
      if (files.length > remainingSlots) {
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
    [attachments, modelSupportsImage, router, selectedModelId, submitError, toast]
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
        onRemoveAttachment={handleRemoveAttachment}
        gatewayConfigured={gatewayConfigured}
        submitting={submitting}
        error={submitError}
        variant="home"
        autoFocus={gatewayConfigured}
      />
    </div>
  );
}
