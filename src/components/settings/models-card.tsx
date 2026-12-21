"use client";

import * as React from "react";
import { Layers, RefreshCw, Search, X } from "lucide-react";
import {
  Banner,
  Button,
  EmptyState,
  Input,
  Skeleton,
  useToast,
} from "@/components/ui";
import {
  ApiClientError,
  listModels,
  refreshModels,
  updateSettings,
} from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import type { ModelRecord } from "@/types/models";
import type { SettingsResponse } from "@/types/settings";
import { ModelRow } from "./model-row";

export interface ModelsCardProps {
  gatewayConfigured: boolean;
  defaultModelId: string | null;
  onSettingsUpdated: (next: SettingsResponse) => void;
}

function ModelsSkeleton() {
  return (
    <div
      className="flex flex-col gap-3"
      aria-label={STRINGS.settings.model.loadingLabel}
      aria-busy="true"
    >
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function ModelsCard({
  gatewayConfigured,
  defaultModelId,
  onSettingsUpdated,
}: ModelsCardProps) {
  const { toast } = useToast();
  const [models, setModels] = React.useState<ModelRecord[]>([]);
  const [fromCache, setFromCache] = React.useState(false);
  const [warning, setWarning] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(gatewayConfigured);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [gatewayMissing, setGatewayMissing] = React.useState(!gatewayConfigured);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [settingDefaultId, setSettingDefaultId] = React.useState<string | null>(
    null
  );
  const [retryTick, setRetryTick] = React.useState(0);

  const handleRetry = React.useCallback(() => {
    setLoading(true);
    setError(null);
    setGatewayMissing(false);
    setRetryTick((tick) => tick + 1);
  }, []);

  React.useEffect(() => {
    if (!gatewayConfigured) {
      return;
    }

    let cancelled = false;
    listModels()
      .then((response) => {
        if (!cancelled) {
          setModels(response.models);
          setFromCache(response.fromCache);
          setWarning(response.warning ?? null);
          setError(null);
          setGatewayMissing(false);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          if (err instanceof ApiClientError && err.code === "GATEWAY_NOT_CONFIGURED") {
            setGatewayMissing(true);
            setError(null);
          } else {
            const message =
              err instanceof ApiClientError
                ? err.message
                : STRINGS.settings.model.refreshError;
            setError(message);
          }
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [gatewayConfigured, retryTick]);

  const filteredModels = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return models;
    }
    return models.filter(
      (model) =>
        model.label.toLowerCase().includes(query) ||
        model.id.toLowerCase().includes(query)
    );
  }, [models, searchQuery]);

  const availableCount = React.useMemo(
    () => models.filter((model) => model.available).length,
    [models]
  );
  const unavailableCount = models.length - availableCount;

  async function handleRefresh() {
    if (refreshing || !gatewayConfigured) {
      return;
    }
    setRefreshing(true);
    setError(null);
    setWarning(null);
    setGatewayMissing(false);
    try {
      const response = await refreshModels();
      setModels(response.models);
      setFromCache(response.fromCache);
      if (response.warning) {
        setWarning(response.warning);
        toast({
          variant: "warning",
          title: STRINGS.settings.model.refreshWarningTitle,
        });
      } else {
        setWarning(null);
        toast({
          variant: "success",
          title: STRINGS.settings.model.refreshSuccess(response.models.length),
        });
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "GATEWAY_NOT_CONFIGURED") {
        setGatewayMissing(true);
      } else {
        const message =
          err instanceof ApiClientError
            ? err.message
            : STRINGS.settings.model.refreshError;
        setError(message);
        toast({ variant: "error", title: message });
      }
    } finally {
      setRefreshing(false);
    }
  }

  function handleModelUpdated(updated: ModelRecord) {
    setModels((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  }

  async function handleSetDefault(model: ModelRecord) {
    if (settingDefaultId || !model.available) {
      return;
    }
    setSettingDefaultId(model.id);
    try {
      const updatedSettings = await updateSettings({
        defaultModelId: model.id,
      });
      onSettingsUpdated(updatedSettings);
      toast({
        variant: "success",
        title: STRINGS.settings.model.setDefaultSuccess(model.label),
      });
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : STRINGS.settings.model.setDefaultError;
      toast({ variant: "error", title: message });
    } finally {
      setSettingDefaultId(null);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold text-text">
            {STRINGS.settings.sections.model.title}
          </h2>
          <p className="text-sm text-text-muted">
            {STRINGS.settings.sections.model.description}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          loading={refreshing}
          disabled={!gatewayConfigured || refreshing}
          onClick={() => void handleRefresh()}
          className="shrink-0 self-start sm:self-auto"
        >
          <RefreshCw
            className="size-4 shrink-0"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{STRINGS.settings.model.refreshButton}</span>
        </Button>
      </div>

      {warning ? (
        <Banner variant="warning">
          <div className="flex flex-col gap-1">
            <p className="font-medium">
              {STRINGS.settings.model.refreshWarningTitle}
            </p>
            <p className="text-xs text-text-muted">{warning}</p>
          </div>
        </Banner>
      ) : null}

      {loading ? (
        <ModelsSkeleton />
      ) : gatewayMissing ? (
        <EmptyState
          icon={<Layers className="size-8" strokeWidth={1.5} />}
          title={STRINGS.settings.model.gatewayMissingTitle}
          description={STRINGS.settings.model.gatewayMissingDescription}
        />
      ) : error && models.length === 0 ? (
        <Banner
          variant="danger"
          action={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleRetry}
            >
              {STRINGS.actions.retry}
            </Button>
          }
        >
          <div className="flex flex-col gap-1">
            <p className="font-medium">
              {STRINGS.settings.model.loadErrorTitle}
            </p>
            <p className="text-xs text-text-muted">{error}</p>
          </div>
        </Banner>
      ) : models.length === 0 ? (
        <EmptyState
          icon={<Layers className="size-8" strokeWidth={1.5} />}
          title={STRINGS.settings.model.emptyTitle}
          description={STRINGS.settings.model.emptyDescription}
          action={
            <Button
              type="button"
              variant="secondary"
              loading={refreshing}
              onClick={() => void handleRefresh()}
            >
              {STRINGS.settings.model.refreshButton}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-3 left-3 size-4 text-text-muted"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label={STRINGS.settings.model.searchLabel}
                placeholder={STRINGS.settings.model.searchPlaceholder}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                className="pl-10 pr-10"
              />
              {searchQuery ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={STRINGS.settings.model.clearSearchAria}
                  onClick={() => setSearchQuery("")}
                  className="absolute top-0 right-0"
                >
                  <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted tabular-nums">
              <span>
                {STRINGS.settings.model.countSummary(
                  filteredModels.length,
                  models.length
                )}
              </span>
              <span className="flex flex-wrap items-center gap-2">
                <span>
                  {STRINGS.settings.model.availableSummary(
                    availableCount,
                    unavailableCount
                  )}
                </span>
                {fromCache ? (
                  <span>· {STRINGS.settings.model.fromCacheLabel}</span>
                ) : null}
              </span>
            </div>
          </div>

          {filteredModels.length === 0 ? (
            <EmptyState
              icon={<Search className="size-8" strokeWidth={1.5} />}
              title={STRINGS.settings.model.searchEmptyTitle}
              description={STRINGS.settings.model.searchEmptyDescription(
                searchQuery.trim()
              )}
            />
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
              {filteredModels.map((model) => (
                <ModelRow
                  key={model.id}
                  model={model}
                  isDefault={defaultModelId === model.id}
                  settingDefault={settingDefaultId === model.id}
                  onModelUpdated={handleModelUpdated}
                  onSetDefault={(item) => void handleSetDefault(item)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
