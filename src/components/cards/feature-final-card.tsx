"use client";

import * as React from "react";
import { Check, Loader, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError, runProjectAction } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  groupFinalFeaturesByCategory,
  type FeatureFinalPayload,
  type FeatureFinalState,
} from "@/types/features";

export interface FeatureFinalCardProps {
  projectId: string;
  messageId: string;
  payload: FeatureFinalPayload;
  initialState: FeatureFinalState;
  superseded?: boolean;
  disabled?: boolean;
  onConfirmed?: (messageId: string, totalSelected: number) => void | Promise<void>;
  onEditAgain?: () => void;
  onUnauthorized?: () => void;
  className?: string;
}

export function FeatureFinalCard({
  projectId,
  messageId,
  payload,
  initialState,
  superseded = false,
  disabled = false,
  onConfirmed,
  onEditAgain,
  onUnauthorized,
  className,
}: FeatureFinalCardProps) {
  const [localConfirmed, setLocalConfirmed] = React.useState<boolean>(false);
  const [isConfirming, setIsConfirming] = React.useState<boolean>(false);
  const [confirmError, setConfirmError] = React.useState<string | null>(null);
  const mountedRef = React.useRef(true);
  const headingId = React.useId();

  const confirmed = localConfirmed || initialState.confirmed === true;

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const readOnly = superseded || confirmed || disabled;
  const groupedCategories = React.useMemo(
    () => groupFinalFeaturesByCategory(payload),
    [payload]
  );

  const handleConfirm = async () => {
    if (readOnly || isConfirming) {
      return;
    }
    setIsConfirming(true);
    setConfirmError(null);
    try {
      await runProjectAction(projectId, {
        action: "confirm_features",
      });
      if (!mountedRef.current) {
        return;
      }
      setLocalConfirmed(true);
      await onConfirmed?.(messageId, payload.totalSelected);
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      const message =
        error instanceof ApiClientError
          ? error.message
          : STRINGS.featureFinalCard.confirmError;
      setConfirmError(message);
    } finally {
      if (mountedRef.current) {
        setIsConfirming(false);
      }
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-card-type="fitur_final"
      data-superseded={superseded ? "true" : undefined}
      data-confirmed={confirmed ? "true" : undefined}
      className={cn(
        "flex w-full flex-col rounded-xl border border-border bg-surface text-text",
        superseded && "opacity-60",
        className
      )}
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id={headingId}
              className="text-base font-semibold text-text"
            >
              {STRINGS.featureFinalCard.title}
            </h3>
            {superseded ? (
              <Badge variant="default">
                {STRINGS.featureFinalCard.supersededBadge}
              </Badge>
            ) : confirmed ? (
              <Badge
                variant="done"
                icon={<Check className="size-3.5 shrink-0" strokeWidth={1.75} />}
              >
                {STRINGS.featureFinalCard.confirmedBadge}
              </Badge>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-text-muted tabular-nums">
            {STRINGS.featureFinalCard.subtitle(
              payload.totalSelected,
              groupedCategories.length
            )}
          </p>
          {superseded ? (
            <p className="mt-1 text-xs text-text-muted">
              {STRINGS.featureFinalCard.supersededHint}
            </p>
          ) : confirmed ? (
            <p className="mt-1 text-xs text-text-muted">
              {STRINGS.featureFinalCard.confirmedHint}
            </p>
          ) : null}
        </div>
      </header>

      {/* Content */}
      <div className="flex flex-col divide-y divide-border">
        {/* Ringkasan perubahan yang diterapkan */}
        <section
          aria-label={STRINGS.featureFinalCard.changesTitle(
            payload.changes.length
          )}
          className="px-4 py-4 sm:px-5"
        >
          <h4 className="text-sm font-semibold text-text">
            {STRINGS.featureFinalCard.changesTitle(payload.changes.length)}
          </h4>
          {payload.summaryNote ? (
            <p className="mt-1 text-xs text-text-muted">
              {payload.summaryNote}
            </p>
          ) : null}

          {payload.changes.length === 0 ? (
            <p className="mt-2 text-sm text-text-muted">
              {STRINGS.featureFinalCard.noChanges}
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {payload.changes.map((change, idx) => (
                <li
                  key={`${change.kind}-${change.code}-${idx}`}
                  className="flex flex-col gap-1 rounded-lg border border-border bg-secondary px-3 py-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium text-text tabular-nums">
                      {change.code}
                    </span>
                    <Badge
                      variant={change.kind === "added" ? "mvp" : "default"}
                      icon={
                        change.kind === "added" ? (
                          <Plus
                            className="size-3 shrink-0"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <Pencil
                            className="size-3 shrink-0"
                            strokeWidth={1.5}
                          />
                        )
                      }
                    >
                      {change.kind === "added"
                        ? STRINGS.featureFinalCard.changeAddedBadge
                        : STRINGS.featureFinalCard.changeUpdatedBadge}
                    </Badge>
                    <span className="text-sm font-medium text-text">
                      {change.name}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted">{change.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Daftar fitur terpilih per kategori */}
        {groupedCategories.map((group) => (
          <section
            key={group.category}
            className="px-4 py-4 sm:px-5"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-text">
                {group.category}
              </h4>
              <span className="text-xs font-medium text-text-muted tabular-nums">
                {STRINGS.featureFinalCard.categoryCount(group.items.length)}
              </span>
            </div>

            <ul className="flex flex-col divide-y divide-border">
              {group.items.map((item) => (
                <li
                  key={item.code}
                  className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-medium text-text-muted tabular-nums">
                      {item.code}
                    </span>
                    <span className="text-sm font-medium text-text">
                      {item.name}
                    </span>
                    <Badge variant={item.tier === "MVP" ? "mvp" : "advanced"}>
                      {item.tier}
                    </Badge>
                    {item.source === "user" ? (
                      <Badge variant="default">
                        {STRINGS.featureFinalCard.sourceUserLabel}
                      </Badge>
                    ) : null}
                    <span className="text-xs text-text-muted tabular-nums">
                      {STRINGS.featureFinalCard.effortShort(item.effort)}
                    </span>
                  </div>
                  <p className="text-sm text-text-muted">{item.description}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1">
          {confirmError ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {confirmError}
            </p>
          ) : !readOnly ? (
            <p className="text-xs text-text-muted">
              {STRINGS.featureFinalCard.confirmHint}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="md"
            disabled={readOnly || isConfirming}
            onClick={() => onEditAgain?.()}
          >
            {STRINGS.actions.editAgain}
          </Button>
          <Button
            variant="primary"
            size="md"
            loading={isConfirming}
            disabled={readOnly || isConfirming}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {STRINGS.actions.confirmFeatures}
          </Button>
        </div>
      </footer>
    </section>
  );
}

export interface FeatureFinalSkeletonProps {
  progressLabel?: string | null;
  className?: string;
}

export function FeatureFinalSkeleton({
  progressLabel,
  className,
}: FeatureFinalSkeletonProps) {
  return (
    <section
      aria-busy="true"
      aria-live="polite"
      className={cn(
        "flex w-full flex-col rounded-xl border border-border bg-surface",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Loader
              className="size-4 shrink-0 text-text-muted motion-safe:animate-spinner"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span className="text-sm font-semibold text-text">
              {STRINGS.featureFinalCard.loadingTitle}
            </span>
          </div>
          <p className="text-xs text-text-muted">
            {progressLabel && progressLabel.trim().length > 0
              ? progressLabel
              : STRINGS.featureFinalCard.loadingDefaultLabel}
          </p>
        </div>
        <Skeleton className="h-6 w-20" radius="full" />
      </div>

      <div className="flex flex-col divide-y divide-border p-4 sm:p-5">
        <div className="flex flex-col gap-2 pb-4">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-14 w-full" />
        </div>
        <div className="flex flex-col gap-3 pt-4">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </section>
  );
}
