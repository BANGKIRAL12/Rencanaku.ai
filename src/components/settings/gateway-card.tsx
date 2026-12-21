"use client";

import * as React from "react";
import { Check, Circle, Trash2 } from "lucide-react";
import {
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  Input,
  useToast,
} from "@/components/ui";
import {
  ApiClientError,
  testGatewayConnection,
  testGatewayModel,
  updateSettings,
} from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import type { PublicGatewaySettings, SettingsResponse } from "@/types/settings";

export interface GatewayCardProps {
  gateway: PublicGatewaySettings;
  defaultModelId: string | null;
  onUpdated: (next: SettingsResponse) => void;
}

type TestBannerState =
  | { kind: "success"; message: string }
  | { kind: "danger"; message: string }
  | null;

export function GatewayCard({
  gateway,
  defaultModelId,
  onUpdated,
}: GatewayCardProps) {
  const { toast } = useToast();
  const [name, setName] = React.useState(gateway.name);
  const [baseUrl, setBaseUrl] = React.useState(gateway.baseUrl);
  const [apiKey, setApiKey] = React.useState("");
  const [testModelId, setTestModelId] = React.useState(defaultModelId ?? "");

  const [nameError, setNameError] = React.useState<string | undefined>();
  const [baseUrlError, setBaseUrlError] = React.useState<string | undefined>();
  const [apiKeyError, setApiKeyError] = React.useState<string | undefined>();
  const [testModelError, setTestModelError] = React.useState<
    string | undefined
  >();

  const [saving, setSaving] = React.useState(false);
  const [testingConnection, setTestingConnection] = React.useState(false);
  const [testingModel, setTestingModel] = React.useState(false);
  const [clearingKey, setClearingKey] = React.useState(false);
  const [clearDialogOpen, setClearDialogOpen] = React.useState(false);
  const [testResult, setTestResult] = React.useState<TestBannerState>(null);

  const busy = saving || testingConnection || testingModel || clearingKey;

  function clearFieldErrors() {
    setNameError(undefined);
    setBaseUrlError(undefined);
    setApiKeyError(undefined);
    setTestModelError(undefined);
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }

    clearFieldErrors();
    setTestResult(null);

    const trimmedBaseUrl = baseUrl.trim();
    if (!trimmedBaseUrl) {
      setBaseUrlError(STRINGS.settings.gateway.baseUrlRequiredError);
      return;
    }

    setSaving(true);
    try {
      const prevBaseUrl = gateway.baseUrl;
      const hadKeyInput = apiKey.trim().length > 0;
      const updated = await updateSettings({
        gateway: {
          name: name.trim(),
          baseUrl: trimmedBaseUrl,
        },
        ...(hadKeyInput ? { apiKey: apiKey.trim() } : {}),
      });

      onUpdated(updated);
      setName(updated.gateway.name);
      setBaseUrl(updated.gateway.baseUrl);
      setApiKey("");

      const cacheCleared =
        hadKeyInput || prevBaseUrl !== updated.gateway.baseUrl;
      toast({
        variant: "success",
        title: cacheCleared
          ? STRINGS.settings.gateway.saveSuccessCacheCleared
          : STRINGS.settings.gateway.saveSuccess,
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fieldErrors?.["gateway.name"]?.[0]) {
          setNameError(error.fieldErrors["gateway.name"][0]);
        }
        if (error.fieldErrors?.["gateway.baseUrl"]?.[0]) {
          setBaseUrlError(error.fieldErrors["gateway.baseUrl"][0]);
        }
        if (error.fieldErrors?.apiKey?.[0]) {
          setApiKeyError(error.fieldErrors.apiKey[0]);
        }
        if (
          !error.fieldErrors?.["gateway.name"] &&
          !error.fieldErrors?.["gateway.baseUrl"] &&
          !error.fieldErrors?.apiKey
        ) {
          toast({ variant: "error", title: error.message });
        }
      } else {
        toast({ variant: "error", title: STRINGS.settings.gateway.saveError });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleClearKey() {
    if (busy) {
      return;
    }

    setClearingKey(true);
    setTestResult(null);
    try {
      const updated = await updateSettings({ clearApiKey: true });
      onUpdated(updated);
      setApiKey("");
      setClearDialogOpen(false);
      toast({
        variant: "success",
        title: STRINGS.settings.gateway.clearApiKeySuccess,
      });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : STRINGS.settings.gateway.saveError;
      toast({ variant: "error", title: message });
    } finally {
      setClearingKey(false);
    }
  }

  async function handleTestConnection() {
    if (busy) {
      return;
    }

    clearFieldErrors();
    setTestResult(null);

    const trimmedBaseUrl = baseUrl.trim();
    if (!trimmedBaseUrl) {
      setBaseUrlError(STRINGS.settings.gateway.baseUrlRequiredError);
      return;
    }

    setTestingConnection(true);
    try {
      const result = await testGatewayConnection({
        baseUrl: trimmedBaseUrl,
        ...(apiKey.trim().length > 0 ? { apiKey: apiKey.trim() } : {}),
      });
      setTestResult({
        kind: "success",
        message: STRINGS.settings.gateway.testConnectionSuccess(
          result.modelCount
        ),
      });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : STRINGS.settings.gateway.testError;
      setTestResult({ kind: "danger", message });
    } finally {
      setTestingConnection(false);
    }
  }

  async function handleTestModel() {
    if (busy) {
      return;
    }

    clearFieldErrors();
    setTestResult(null);

    const trimmedBaseUrl = baseUrl.trim();
    if (!trimmedBaseUrl) {
      setBaseUrlError(STRINGS.settings.gateway.baseUrlRequiredError);
      return;
    }

    const trimmedModel = testModelId.trim();
    if (!trimmedModel) {
      setTestModelError(STRINGS.settings.gateway.testModelRequiredError);
      return;
    }

    setTestingModel(true);
    try {
      const result = await testGatewayModel({
        modelId: trimmedModel,
        baseUrl: trimmedBaseUrl,
        ...(apiKey.trim().length > 0 ? { apiKey: apiKey.trim() } : {}),
      });
      setTestResult({
        kind: "success",
        message: STRINGS.settings.gateway.testModelSuccess(
          result.modelId,
          result.latencyMs
        ),
      });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : STRINGS.settings.gateway.testError;
      setTestResult({ kind: "danger", message });
    } finally {
      setTestingModel(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold text-text">
            {STRINGS.settings.sections.gateway.title}
          </h2>
          <p className="text-sm text-text-muted">
            {STRINGS.settings.sections.gateway.description}
          </p>
        </div>
        <Badge
          variant={gateway.hasApiKey ? "done" : "waiting"}
          icon={
            gateway.hasApiKey ? (
              <Check className="size-4" strokeWidth={1.5} />
            ) : (
              <Circle className="size-4" strokeWidth={1.5} />
            )
          }
        >
          {gateway.hasApiKey
            ? STRINGS.settings.gateway.apiKeyStatusSaved(gateway.apiKeyLast4)
            : STRINGS.settings.gateway.apiKeyStatusEmpty}
        </Badge>
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-4" noValidate>
        <Input
          name="gatewayName"
          label={STRINGS.settings.gateway.nameLabel}
          placeholder={STRINGS.settings.gateway.namePlaceholder}
          hint={STRINGS.settings.gateway.nameHint}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (nameError) {
              setNameError(undefined);
            }
          }}
          error={nameError}
          disabled={busy}
        />

        <Input
          name="gatewayBaseUrl"
          type="url"
          label={STRINGS.settings.gateway.baseUrlLabel}
          placeholder={STRINGS.settings.gateway.baseUrlPlaceholder}
          hint={STRINGS.settings.gateway.baseUrlHint}
          autoComplete="off"
          spellCheck={false}
          value={baseUrl}
          onChange={(event) => {
            setBaseUrl(event.target.value);
            if (baseUrlError) {
              setBaseUrlError(undefined);
            }
            if (testResult) {
              setTestResult(null);
            }
          }}
          error={baseUrlError}
          disabled={busy}
        />

        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Input
              name="gatewayApiKey"
              type="password"
              label={STRINGS.settings.gateway.apiKeyLabel}
              placeholder={
                gateway.hasApiKey
                  ? STRINGS.settings.gateway.apiKeyStoredPlaceholder
                  : STRINGS.settings.gateway.apiKeyPlaceholder
              }
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                if (apiKeyError) {
                  setApiKeyError(undefined);
                }
                if (testResult) {
                  setTestResult(null);
                }
              }}
              error={apiKeyError}
              disabled={busy}
            />
            {gateway.hasApiKey ? (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setClearDialogOpen(true)}
                className="self-start sm:self-auto"
              >
                <Trash2
                  className="size-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <span>{STRINGS.settings.gateway.clearApiKey}</span>
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-text-muted">
            {gateway.hasApiKey
              ? STRINGS.settings.gateway.apiKeySavedHint(gateway.apiKeyLast4)
              : STRINGS.settings.gateway.apiKeyEmptyHint}
          </p>
        </div>

        <Input
          name="testModelId"
          label={STRINGS.settings.gateway.testModelLabel}
          placeholder={STRINGS.settings.gateway.testModelPlaceholder}
          hint={STRINGS.settings.gateway.testModelHint}
          autoComplete="off"
          spellCheck={false}
          value={testModelId}
          onChange={(event) => {
            setTestModelId(event.target.value);
            if (testModelError) {
              setTestModelError(undefined);
            }
          }}
          error={testModelError}
          disabled={busy}
        />

        {testResult ? (
          <Banner variant={testResult.kind === "success" ? "success" : "danger"}>
            {testResult.message}
          </Banner>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="secondary"
            loading={testingConnection}
            disabled={busy && !testingConnection}
            onClick={() => void handleTestConnection()}
          >
            {STRINGS.settings.gateway.testConnection}
          </Button>
          <Button
            type="button"
            variant="secondary"
            loading={testingModel}
            disabled={busy && !testingModel}
            onClick={() => void handleTestModel()}
          >
            {STRINGS.settings.gateway.testModel}
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={saving}
            disabled={busy && !saving}
          >
            {STRINGS.common.save}
          </Button>
        </div>
      </form>

      <ConfirmDialog
        open={clearDialogOpen}
        onOpenChange={setClearDialogOpen}
        title={STRINGS.settings.gateway.clearApiKeyTitle}
        description={STRINGS.settings.gateway.clearApiKeyDescription}
        confirmLabel={STRINGS.settings.gateway.clearApiKey}
        variant="danger"
        loading={clearingKey}
        onConfirm={handleClearKey}
      />
    </section>
  );
}
