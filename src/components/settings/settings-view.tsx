"use client";

import * as React from "react";
import { Banner, Button, Skeleton } from "@/components/ui";
import { ApiClientError, getSettings } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import type { SettingsResponse } from "@/types/settings";
import { GatewayCard } from "./gateway-card";
import { GeneralCard } from "./general-card";
import { ModelsCard } from "./models-card";
import { SecurityCard } from "./security-card";

function PendingSectionCard({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 md:p-6">
      <h2 className="text-xl font-semibold text-text">{title}</h2>
      <p className="text-sm text-text-muted">{description}</p>
      <p className="text-xs text-text-muted">
        {STRINGS.settings.sectionPending}
      </p>
    </section>
  );
}

function SettingsSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      aria-label={STRINGS.settings.loadingLabel}
      aria-busy="true"
    >
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-6">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
      <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-6">
        <Skeleton className="h-6 w-24" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    </div>
  );
}

export function SettingsView() {
  const [data, setData] = React.useState<SettingsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const [reloadTick, setReloadTick] = React.useState(0);

  const handleRetry = React.useCallback(() => {
    setLoading(true);
    setError(null);
    setReloadTick((tick) => tick + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    getSettings()
      .then((response) => {
        if (!cancelled) {
          setData(response);
          setError(null);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message =
            err instanceof ApiClientError
              ? err.message
              : STRINGS.settings.loadErrorDescription;
          setError(message);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  if (loading && !data) {
    return <SettingsSkeleton />;
  }

  if (error && !data) {
    return (
      <Banner
        variant="danger"
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleRetry}
          >
            {STRINGS.actions.retry}
          </Button>
        }
      >
        <div className="flex flex-col gap-1">
          <p className="font-medium">{STRINGS.settings.loadErrorTitle}</p>
          <p className="text-xs text-text-muted">{error}</p>
        </div>
      </Banner>
    );
  }

  if (!data) {
    return null;
  }

  const gatewayKey = `${data.gateway.baseUrl}|${data.gateway.hasApiKey}|${data.gateway.apiKeyLast4 ?? ""}`;

  return (
    <div className="flex flex-col gap-6">
      <GatewayCard
        gateway={data.gateway}
        defaultModelId={data.defaultModelId}
        onUpdated={setData}
      />

      <ModelsCard
        key={gatewayKey}
        gatewayConfigured={data.gateway.baseUrl.length > 0}
        defaultModelId={data.defaultModelId}
        onSettingsUpdated={setData}
      />

      <PendingSectionCard
        title={STRINGS.settings.sections.search.title}
        description={STRINGS.settings.sections.search.description}
      />

      <GeneralCard general={data.general} onUpdated={setData} />

      <SecurityCard />

      <PendingSectionCard
        title={STRINGS.settings.sections.backup.title}
        description={STRINGS.settings.sections.backup.description}
      />
    </div>
  );
}
