"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  createProjectFromPrompt,
  listModels,
  updateSettings,
} from "@/lib/api-client";
import { resolveActiveModelId } from "@/lib/model-filter";
import {
  clearPromptDraft,
  PROMPT_DRAFT_DEBOUNCE_MS,
  readPromptDraft,
  writePromptDraft,
} from "@/lib/prompt-draft";
import { STRINGS } from "@/lib/strings";
import type { ModelRecord } from "@/types/models";
import { PromptBox } from "./prompt-box";

export interface HomePromptSectionProps {
  gatewayConfigured: boolean;
  initialModels: ModelRecord[];
  initialDefaultModelId: string | null;
}

const HOME_DRAFT_SCOPE = "home";

export function HomePromptSection({
  gatewayConfigured,
  initialModels,
  initialDefaultModelId,
}: HomePromptSectionProps) {
  const router = useRouter();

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

  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

  const handleSubmit = async () => {
    if (!gatewayConfigured || submitting) {
      return;
    }
    const trimmed = promptText.trim();
    if (!trimmed) {
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await createProjectFromPrompt({
        text: promptText,
        attachmentIds: [],
        modelId: selectedModelId,
      });
      clearPromptDraft(HOME_DRAFT_SCOPE);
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
        gatewayConfigured={gatewayConfigured}
        submitting={submitting}
        error={submitError}
        variant="home"
        autoFocus={gatewayConfigured}
      />
    </div>
  );
}
