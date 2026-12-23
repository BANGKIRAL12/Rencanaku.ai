"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Loader,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError, runProjectAction } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type {
  StackConfirmPayload,
  StackConfirmRow,
  StackConfirmState,
} from "@/types/stack";

export interface StackConfirmCardProps {
  projectId: string;
  messageId: string;
  payload: StackConfirmPayload;
  initialState: StackConfirmState;
  superseded?: boolean;
  disabled?: boolean;
  onApproved?: (messageId: string, itemCount: number) => void | Promise<void>;
  onRetryVerification?: (messageId: string) => void | Promise<void>;
  onContinuedUnverified?: (messageId: string) => void | Promise<void>;
  onUnauthorized?: () => void;
  className?: string;
}

function renderRowBadge(row: StackConfirmRow) {
  if (row.status === "unreachable") {
    return (
      <Badge variant="danger">
        {STRINGS.stackConfirm.unreachableBadge}
      </Badge>
    );
  }
  if (row.status === "unverified") {
    return (
      <Badge variant="warning">
        {STRINGS.stackConfirm.unverifiedBadge}
      </Badge>
    );
  }
  if (row.status === "warning") {
    return (
      <Badge variant="warning">
        {STRINGS.stackConfirm.warningBadge}
      </Badge>
    );
  }
  return null;
}

export function StackConfirmCard({
  projectId,
  messageId,
  payload,
  initialState,
  superseded = false,
  disabled = false,
  onApproved,
  onRetryVerification,
  onContinuedUnverified,
  onUnauthorized,
  className,
}: StackConfirmCardProps) {
  const [localApproved, setLocalApproved] = React.useState(false);
  const [localContinuedUnverified, setLocalContinuedUnverified] = React.useState(false);
  const [isApproving, setIsApproving] = React.useState(false);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [isContinuingUnverified, setIsContinuingUnverified] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const mountedRef = React.useRef(true);
  const copyTimerRef = React.useRef<number | null>(null);
  const headingId = React.useId();

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const approved = localApproved || initialState.approved === true;
  const continuedUnverified =
    localContinuedUnverified ||
    initialState.continueUnverified === true ||
    payload.unverifiedMode === true;

  const hasUnreachableRows = payload.rows.some((r) => r.status === "unreachable");
  const hasUnverifiedRows = payload.rows.some((r) => r.status === "unverified");
  const hasWarningRows = payload.rows.some((r) => r.status === "warning");
  const showUnreachableBanner =
    !superseded && !approved && hasUnreachableRows && !continuedUnverified;
  const isBusy = isApproving || isRetrying || isContinuingUnverified;
  const readOnly = superseded || approved || disabled || isBusy;

  const handleCopyCommand = async () => {
    if (!payload.installCommand) {
      return;
    }
    try {
      await navigator.clipboard.writeText(payload.installCommand);
      if (!mountedRef.current) {
        return;
      }
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) {
          setCopied(false);
        }
      }, 2000);
    } catch {
      // Abaikan bila clipboard API tidak tersedia di konteks saat ini.
    }
  };

  const handleRetry = async () => {
    if (readOnly) {
      return;
    }
    setIsRetrying(true);
    setActionError(null);
    try {
      await runProjectAction(projectId, { action: "retry_stack_verification" });
      if (!mountedRef.current) {
        return;
      }
      await onRetryVerification?.(messageId);
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : STRINGS.stackConfirm.retryError
      );
    } finally {
      if (mountedRef.current) {
        setIsRetrying(false);
      }
    }
  };

  const handleContinueUnverified = async () => {
    if (readOnly) {
      return;
    }
    setIsContinuingUnverified(true);
    setActionError(null);
    try {
      await runProjectAction(projectId, { action: "continue_unverified_stack" });
      if (!mountedRef.current) {
        return;
      }
      setLocalContinuedUnverified(true);
      await onContinuedUnverified?.(messageId);
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : STRINGS.stackConfirm.continueUnverifiedError
      );
    } finally {
      if (mountedRef.current) {
        setIsContinuingUnverified(false);
      }
    }
  };

  const handleApprove = async () => {
    if (readOnly || showUnreachableBanner) {
      return;
    }
    setIsApproving(true);
    setActionError(null);
    try {
      await runProjectAction(projectId, {
        action: "approve_stack",
        ...(continuedUnverified ? { allowUnverified: true } : {}),
      });
      if (!mountedRef.current) {
        return;
      }
      setLocalApproved(true);
      await onApproved?.(messageId, payload.rows.length);
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      setActionError(
        error instanceof ApiClientError
          ? error.message
          : STRINGS.stackConfirm.approveError
      );
    } finally {
      if (mountedRef.current) {
        setIsApproving(false);
      }
    }
  };

  const headerBadge = superseded ? (
    <Badge variant="default">{STRINGS.stackConfirm.supersededBadge}</Badge>
  ) : approved ? (
    <Badge
      variant="done"
      icon={<Check className="size-3.5" strokeWidth={1.75} />}
    >
      {STRINGS.stackConfirm.approvedBadge}
    </Badge>
  ) : hasUnreachableRows && !continuedUnverified ? (
    <Badge
      variant="danger"
      icon={<ShieldAlert className="size-3.5" strokeWidth={1.5} />}
    >
      {STRINGS.stackConfirm.unreachableBadge}
    </Badge>
  ) : hasUnverifiedRows || continuedUnverified ? (
    <Badge
      variant="warning"
      icon={<AlertTriangle className="size-3.5" strokeWidth={1.5} />}
    >
      {STRINGS.stackConfirm.unverifiedBadge}
    </Badge>
  ) : hasWarningRows ? (
    <Badge
      variant="warning"
      icon={<AlertTriangle className="size-3.5" strokeWidth={1.5} />}
    >
      {STRINGS.stackConfirm.warningBadge}
    </Badge>
  ) : (
    <Badge
      variant="done"
      icon={<ShieldCheck className="size-3.5" strokeWidth={1.5} />}
    >
      {STRINGS.stackConfirm.verifiedBadge}
    </Badge>
  );

  return (
    <section
      aria-labelledby={headingId}
      data-card-type="stack_confirm"
      data-superseded={superseded ? "true" : undefined}
      data-approved={approved ? "true" : undefined}
      data-registry-status={payload.registryStatus}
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
            <h3 id={headingId} className="text-base font-semibold text-text">
              {STRINGS.stackConfirm.title}
            </h3>
            {headerBadge}
          </div>
          <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-text-muted">
            <div className="flex items-center gap-1.5">
              <dt>{STRINGS.stackConfirm.runtimeLabel}:</dt>
              <dd className="font-mono text-code text-text tabular-nums">
                {payload.runtime}
              </dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt>{STRINGS.stackConfirm.packageManagerLabel}:</dt>
              <dd className="font-mono text-code text-text">
                {payload.packageManager}
              </dd>
            </div>
          </dl>
        </div>
      </header>

      {/* Body */}
      <div className="flex flex-col gap-5 px-4 py-4 sm:px-5">
        {superseded ? (
          <p className="text-xs text-text-muted">
            {STRINGS.stackConfirm.supersededHint}
          </p>
        ) : approved ? (
          <p className="text-xs text-text-muted">
            {STRINGS.stackConfirm.approvedHint}
          </p>
        ) : null}

        {showUnreachableBanner ? (
          <Banner
            variant="warning"
            action={
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void handleRetry();
                  }}
                  disabled={readOnly}
                >
                  {isRetrying ? (
                    <Loader
                      className="size-4 shrink-0 animate-spin"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : (
                    <RefreshCw
                      className="size-4 shrink-0"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  )}
                  <span>{STRINGS.actions.retry}</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void handleContinueUnverified();
                  }}
                  disabled={readOnly}
                >
                  {isContinuingUnverified ? (
                    <Loader
                      className="size-4 shrink-0 animate-spin"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>{STRINGS.stackConfirm.continueUnverifiedButton}</span>
                </Button>
              </>
            }
          >
            <div className="flex flex-col gap-0.5">
              <span className="font-medium text-text">
                {STRINGS.stackConfirm.unreachableBannerTitle}
              </span>
              <span className="text-xs text-text-muted">
                {STRINGS.stackConfirm.unreachableBannerDescription}
              </span>
            </div>
          </Banner>
        ) : null}

        {/* Stack Table */}
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              {STRINGS.stackConfirm.tableCaption}
            </caption>
            <thead className="bg-secondary text-xs font-medium text-text-muted">
              <tr className="border-b border-border">
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">
                  {STRINGS.stackConfirm.colLayer}
                </th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">
                  {STRINGS.stackConfirm.colChoice}
                </th>
                <th scope="col" className="px-3 py-2.5 whitespace-nowrap">
                  {STRINGS.stackConfirm.colVersion}
                </th>
                <th scope="col" className="px-3 py-2.5">
                  {STRINGS.stackConfirm.colReason}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-surface">
              {payload.rows.map((row) => {
                const rowBadge = renderRowBadge(row);
                return (
                  <tr
                    key={`${row.ecosystem}-${row.layer}-${row.name}`}
                    className="align-top transition-colors duration-fast hover:bg-secondary/40"
                  >
                    <td className="px-3 py-2.5 text-xs font-medium whitespace-nowrap text-text-muted">
                      {row.layer}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-text">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{row.choice}</span>
                        {rowBadge}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-mono text-code text-text tabular-nums">
                          {row.version}
                        </span>
                        {row.resolvedFrom ? (
                          <span className="font-mono text-xs text-text-muted tabular-nums">
                            {STRINGS.stackConfirm.resolvedFromLabel(row.resolvedFrom)}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-xs leading-relaxed text-text-muted">
                      <span>{row.reason}</span>
                      {row.warnings.length > 0 ? (
                        <ul className="mt-1 flex flex-col gap-0.5 text-text">
                          {row.warnings.map((warning, idx) => (
                            <li key={`${row.name}-warn-${idx}`} className="flex items-start gap-1.5">
                              <AlertTriangle
                                className="mt-0.5 size-3.5 shrink-0 text-warning"
                                strokeWidth={1.5}
                                aria-hidden="true"
                              />
                              <span>{warning}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Routes */}
        {payload.routes.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h4 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
              {STRINGS.stackConfirm.routesTitle}
            </h4>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {payload.routes.map((route) => (
                <li
                  key={route.path}
                  className="flex items-start gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs"
                >
                  <code className="shrink-0 font-mono text-code font-medium text-text">
                    {route.path}
                  </code>
                  <span className="text-text-muted">{route.purpose}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* Install command */}
        {payload.installCommand ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
                {STRINGS.stackConfirm.installCommandTitle}
              </h4>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void handleCopyCommand();
                }}
                aria-label={STRINGS.stackConfirm.copyCommandAria}
              >
                {copied ? (
                  <Check
                    className="size-3.5 shrink-0 text-accent"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Copy
                    className="size-3.5 shrink-0"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                )}
                <span>{copied ? STRINGS.actions.copied : STRINGS.actions.copy}</span>
              </Button>
            </div>
            <pre className="overflow-x-auto rounded-lg border border-border bg-background px-3.5 py-3 font-mono text-code text-text">
              <code>{payload.installCommand}</code>
            </pre>
          </div>
        ) : null}

        {/* Compatibility notes */}
        {payload.notes.length > 0 ? (
          <div className="flex flex-col gap-2">
            <h4 className="text-xs font-semibold tracking-wide text-text-muted uppercase">
              {STRINGS.stackConfirm.notesTitle}
            </h4>
            <ul className="flex flex-col gap-1.5 rounded-lg border border-border bg-background px-3.5 py-3 text-xs leading-relaxed text-text">
              {payload.notes.map((note, idx) => (
                <li key={`note-${idx}`} className="flex items-start gap-2">
                  <span
                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-text-muted"
                    aria-hidden="true"
                  />
                  <span>{note}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {actionError ? (
          <Banner variant="danger">{actionError}</Banner>
        ) : null}
      </div>

      {/* Footer */}
      {!superseded && !approved ? (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
          <p className="min-w-0 flex-1 text-xs text-text-muted">
            {STRINGS.stackConfirm.changeHint}
          </p>
          <Button
            variant="primary"
            size="md"
            disabled={readOnly || showUnreachableBanner}
            onClick={() => {
              void handleApprove();
            }}
          >
            {isApproving ? (
              <Loader
                className="size-4 shrink-0 animate-spin"
                strokeWidth={1.5}
                aria-hidden="true"
              />
            ) : (
              <Check
                className="size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            <span>{STRINGS.actions.approveStack}</span>
          </Button>
        </footer>
      ) : null}
    </section>
  );
}

export interface StackConfirmSkeletonProps {
  progressLabel?: string | null;
  className?: string;
}

export function StackConfirmSkeleton({
  progressLabel = null,
  className,
}: StackConfirmSkeletonProps) {
  return (
    <section
      aria-busy="true"
      aria-label={STRINGS.stackConfirm.loadingTitle}
      className={cn(
        "flex w-full flex-col rounded-xl border border-border bg-surface text-text",
        className
      )}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-1.5">
          <h3 className="text-base font-semibold text-text">
            {STRINGS.stackConfirm.loadingTitle}
          </h3>
          <p className="text-xs text-text-muted">
            {progressLabel ?? STRINGS.stackConfirm.loadingDefaultLabel}
          </p>
        </div>
        <Loader
          className="size-4 shrink-0 animate-spin text-text-muted"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </header>
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-4/5" />
        <Skeleton className="mt-2 h-12 w-full" />
      </div>
    </section>
  );
}
