"use client";

import * as React from "react";
import { Check, CloudCheck, Loader, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiClientError,
  runProjectAction,
  updateCardState,
} from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  countSelectedFeatureState,
  FEATURE_EXTRA_MAX_LENGTH,
  FEATURE_NOTE_MAX_LENGTH,
  FEATURE_SCALE_TARGETS,
  FEATURE_STATE_DEBOUNCE_MS,
  FEATURE_STATE_MAX_RETRIES,
  groupFeaturesByCategory,
  type FeatureCardExtraItem,
  type FeatureCardPayload,
  type FeatureCardState,
} from "@/types/features";

interface LocalExtraItem {
  localId: string;
  text: string;
  checked: boolean;
}

type SaveStatus = "idle" | "saving" | "saved" | "retrying" | "error";

export interface FeatureChecklistCardProps {
  projectId: string;
  messageId: string;
  payload: FeatureCardPayload;
  initialState: FeatureCardState;
  superseded?: boolean;
  disabled?: boolean;
  onSubmitted?: (messageId: string, selectedCount: number) => void | Promise<void>;
  onUnauthorized?: () => void;
  className?: string;
}

let extraCounter = 0;

function createLocalExtraId(): string {
  extraCounter += 1;
  return `extra-${Date.now()}-${extraCounter}`;
}

function toLocalExtras(
  extras: ReadonlyArray<FeatureCardExtraItem>
): LocalExtraItem[] {
  return extras.map((item) => ({
    localId: item.id && item.id.trim() ? item.id : createLocalExtraId(),
    text: item.text.slice(0, FEATURE_EXTRA_MAX_LENGTH),
    checked: item.checked,
  }));
}

function toStatePayload(
  selections: Record<string, boolean>,
  extras: ReadonlyArray<LocalExtraItem>,
  note: string
): FeatureCardState {
  return {
    selections,
    extras: extras.map((item) => ({
      id: item.localId,
      text: item.text.slice(0, FEATURE_EXTRA_MAX_LENGTH),
      checked: item.checked,
    })),
    note: note.slice(0, FEATURE_NOTE_MAX_LENGTH),
    submitted: false,
  };
}

export function FeatureChecklistCard({
  projectId,
  messageId,
  payload,
  initialState,
  superseded = false,
  disabled = false,
  onSubmitted,
  onUnauthorized,
  className,
}: FeatureChecklistCardProps) {
  const [selections, setSelections] = React.useState<Record<string, boolean>>(
    () => ({ ...initialState.selections })
  );
  const [extras, setExtras] = React.useState<LocalExtraItem[]>(() =>
    toLocalExtras(initialState.extras)
  );
  const [note, setNote] = React.useState<string>(() => initialState.note);
  const [submitted, setSubmitted] = React.useState<boolean>(
    () => initialState.submitted === true
  );
  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("idle");
  const [retryAttempt, setRetryAttempt] = React.useState<number>(0);
  const [isSubmitting, setIsSubmitting] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const mountedRef = React.useRef(true);
  const debounceTimerRef = React.useRef<number | null>(null);
  const retryTimerRef = React.useRef<number | null>(null);
  const saveAbortRef = React.useRef<AbortController | null>(null);
  const latestStateRef = React.useRef<FeatureCardState>(
    toStatePayload(initialState.selections, toLocalExtras(initialState.extras), initialState.note)
  );
  const lastSavedKeyRef = React.useRef<string>("");
  const baseId = React.useId();

  const readOnly = superseded || submitted || disabled;

  const groupedCategories = React.useMemo(
    () => groupFeaturesByCategory(payload),
    [payload]
  );

  const currentState = React.useMemo<FeatureCardState>(
    () => toStatePayload(selections, extras, note),
    [extras, note, selections]
  );

  React.useEffect(() => {
    latestStateRef.current = currentState;
  }, [currentState]);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      saveAbortRef.current?.abort();
      saveAbortRef.current = null;
    };
  }, []);

  const clearScheduledTimers = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const persistStateRef = React.useRef<
    ((snapshot: FeatureCardState, attempt?: number) => Promise<void>) | null
  >(null);

  const persistState = React.useCallback(
    async (snapshot: FeatureCardState, attempt = 0): Promise<void> => {
      if (!mountedRef.current || superseded || submitted) {
        return;
      }
      saveAbortRef.current?.abort();
      const controller = new AbortController();
      saveAbortRef.current = controller;

      if (mountedRef.current) {
        setSaveStatus(attempt > 0 ? "retrying" : "saving");
        setRetryAttempt(attempt);
      }

      try {
        await updateCardState(projectId, messageId, snapshot, {
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }
        lastSavedKeyRef.current = JSON.stringify(snapshot);
        setSaveStatus("saved");
        setRetryAttempt(0);
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }
        if (error instanceof ApiClientError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        if (error instanceof ApiClientError && error.status === 409) {
          setSaveStatus("error");
          setRetryAttempt(0);
          return;
        }

        const nextAttempt = attempt + 1;
        if (nextAttempt <= FEATURE_STATE_MAX_RETRIES) {
          setSaveStatus("retrying");
          setRetryAttempt(nextAttempt);
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void persistStateRef.current?.(latestStateRef.current, nextAttempt);
          }, 1000 * nextAttempt);
          return;
        }

        setSaveStatus("error");
        setRetryAttempt(FEATURE_STATE_MAX_RETRIES);
      } finally {
        if (saveAbortRef.current === controller) {
          saveAbortRef.current = null;
        }
      }
    },
    [messageId, onUnauthorized, projectId, submitted, superseded]
  );

  React.useEffect(() => {
    persistStateRef.current = persistState;
  }, [persistState]);

  const scheduleAutosave = React.useCallback(() => {
    if (readOnly) {
      return;
    }
    clearScheduledTimers();
    setSaveStatus("saving");
    setRetryAttempt(0);
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      const snapshot = latestStateRef.current;
      const serialized = JSON.stringify(snapshot);
      if (serialized === lastSavedKeyRef.current) {
        setSaveStatus("saved");
        return;
      }
      void persistState(snapshot, 0);
    }, FEATURE_STATE_DEBOUNCE_MS);
  }, [clearScheduledTimers, persistState, readOnly]);

  const handleToggleFeature = (code: string, checked: boolean) => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    setSelections((prev) => ({
      ...prev,
      [code]: checked,
    }));
    scheduleAutosave();
  };

  const handleSelectCategory = (codes: string[], checked: boolean) => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    setSelections((prev) => {
      const next = { ...prev };
      for (const code of codes) {
        next[code] = checked;
      }
      return next;
    });
    scheduleAutosave();
  };

  const handleAddExtraRow = () => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    setExtras((prev) => [
      ...prev,
      { localId: createLocalExtraId(), text: "", checked: true },
    ]);
    scheduleAutosave();
  };

  const handleUpdateExtraText = (localId: string, nextText: string) => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    const trimmedLength = nextText.slice(0, FEATURE_EXTRA_MAX_LENGTH);
    setExtras((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, text: trimmedLength } : item
      )
    );
    scheduleAutosave();
  };

  const handleToggleExtra = (localId: string, checked: boolean) => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    setExtras((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, checked } : item
      )
    );
    scheduleAutosave();
  };

  const handleRemoveExtra = (localId: string) => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    setExtras((prev) => prev.filter((item) => item.localId !== localId));
    scheduleAutosave();
  };

  const handleNoteChange = (nextNote: string) => {
    if (readOnly) {
      return;
    }
    setSubmitError(null);
    setNote(nextNote.slice(0, FEATURE_NOTE_MAX_LENGTH));
    scheduleAutosave();
  };

  const handleRetrySave = () => {
    if (readOnly) {
      return;
    }
    clearScheduledTimers();
    void persistState(latestStateRef.current, 0);
  };

  const selectedCount = countSelectedFeatureState(payload, currentState);
  const scaleLabel = FEATURE_SCALE_TARGETS[payload.scale]?.label ?? "Sedang";
  const noteId = `${baseId}-note`;
  const headingId = `${baseId}-heading`;

  const handleSubmit = async () => {
    if (readOnly || selectedCount === 0 || isSubmitting) {
      return;
    }

    clearScheduledTimers();
    saveAbortRef.current?.abort();
    setIsSubmitting(true);
    setSubmitError(null);

    const cleanedExtras = extras
      .map((item) => ({
        text: item.text.trim().slice(0, FEATURE_EXTRA_MAX_LENGTH),
        checked: item.checked,
      }))
      .filter((item) => item.text.length > 0);

    try {
      await runProjectAction(projectId, {
        action: "submit_features",
        messageId,
        selections,
        extras: cleanedExtras,
        note,
      });
      if (!mountedRef.current) {
        return;
      }
      setSubmitted(true);
      setSaveStatus("idle");
      setRetryAttempt(0);
      await onSubmitted?.(messageId, selectedCount);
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
          : STRINGS.featureCard.submitError;
      setSubmitError(message);
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      data-card-type="fitur"
      data-superseded={superseded ? "true" : undefined}
      data-submitted={submitted ? "true" : undefined}
      className={cn(
        "flex w-full flex-col rounded-xl border border-border bg-surface text-text",
        superseded && "opacity-60",
        className
      )}
    >
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={headingId} className="text-base font-semibold text-text">
              {STRINGS.featureCard.title}
            </h2>
            {superseded ? (
              <Badge variant="default">
                {STRINGS.featureCard.supersededBadge}
              </Badge>
            ) : submitted ? (
              <Badge
                variant="done"
                icon={<Check className="size-3" strokeWidth={2} />}
              >
                {STRINGS.featureCard.submittedBadge}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-text-muted">
            {STRINGS.featureCard.subtitle(payload.features.length, scaleLabel)}
          </p>
          {superseded ? (
            <p className="text-xs text-text-muted">
              {STRINGS.featureCard.supersededHint}
            </p>
          ) : submitted ? (
            <p className="text-xs text-text-muted">
              {STRINGS.featureCard.submittedHint}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && saveStatus !== "idle" ? (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-1.5 text-xs font-medium text-text-muted"
            >
              {saveStatus === "saving" ? (
                <>
                  <Loader
                    className="size-3.5 shrink-0 motion-safe:animate-spinner"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>{STRINGS.featureCard.savingStatus}</span>
                </>
              ) : saveStatus === "saved" ? (
                <>
                  <CloudCheck
                    className="size-3.5 shrink-0 text-accent"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>{STRINGS.featureCard.savedStatus}</span>
                </>
              ) : saveStatus === "retrying" ? (
                <>
                  <Loader
                    className="size-3.5 shrink-0 text-warning motion-safe:animate-spinner"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span className="text-text">
                    {STRINGS.featureCard.retryingStatus(
                      retryAttempt,
                      FEATURE_STATE_MAX_RETRIES
                    )}
                  </span>
                </>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="text-danger">
                    {STRINGS.featureCard.saveErrorStatus}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleRetrySave}
                    className="h-7 px-2 text-xs"
                  >
                    <RotateCcw
                      className="size-3.5 shrink-0"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <span>{STRINGS.featureCard.saveRetryButton}</span>
                  </Button>
                </div>
              )}
            </div>
          ) : null}
          <Badge variant="default" data-testid="feature-selected-count">
            {STRINGS.featureCard.selectedCount(selectedCount)}
          </Badge>
        </div>
      </header>

      {/* Kategori fitur */}
      <div className="flex flex-col divide-y divide-border">
        {groupedCategories.map((group) => {
          const groupCodes = group.items.map((item) => item.code);
          const groupSelectedCount = group.items.filter(
            (item) => selections[item.code] === true
          ).length;
          const allSelected = groupSelectedCount === group.items.length;
          const noneSelected = groupSelectedCount === 0;

          return (
            <fieldset key={group.category} className="m-0 min-w-0 border-0 p-0">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-secondary px-4 py-2.5 sm:px-5">
                <legend className="flex items-center gap-2 p-0 text-sm font-semibold text-text">
                  <span>{group.category}</span>
                  <span className="text-xs font-medium text-text-muted tabular-nums">
                    {STRINGS.featureCard.categoryCount(
                      groupSelectedCount,
                      group.items.length
                    )}
                  </span>
                </legend>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly || allSelected}
                    aria-label={STRINGS.featureCard.selectAllAria(group.category)}
                    onClick={() => handleSelectCategory(groupCodes, true)}
                  >
                    {STRINGS.featureCard.selectAll}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly || noneSelected}
                    aria-label={STRINGS.featureCard.clearAllAria(group.category)}
                    onClick={() => handleSelectCategory(groupCodes, false)}
                  >
                    {STRINGS.featureCard.clearAll}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col">
                {group.items.map((item) => {
                  const checkboxId = `${baseId}-feat-${item.code}`;
                  const isChecked = selections[item.code] === true;
                  const isMvp = item.tier === "MVP";

                  return (
                    <label
                      key={item.code}
                      htmlFor={checkboxId}
                      className={cn(
                        "flex min-h-14 w-full items-start gap-3 border-t border-border px-4 py-3 sm:px-5",
                        "transition-colors duration-150 ease-out",
                        !readOnly && "cursor-pointer hover:bg-secondary",
                        readOnly && "cursor-default"
                      )}
                    >
                      <span className="flex h-6 items-center">
                        <Checkbox
                          id={checkboxId}
                          checked={isChecked}
                          disabled={readOnly}
                          onCheckedChange={(value) =>
                            handleToggleFeature(item.code, value === true)
                          }
                        />
                      </span>

                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <code className="font-mono text-xs font-medium text-text-muted tabular-nums">
                            {item.code}
                          </code>
                          <span className="text-sm font-semibold text-text break-words">
                            {item.name}
                          </span>
                          {item.source === "user" ? (
                            <Badge variant="default">
                              {STRINGS.featureCard.sourceUserLabel}
                            </Badge>
                          ) : null}
                        </span>
                        <span className="text-xs text-text-muted break-words">
                          {item.description}
                        </span>
                      </span>

                      <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5 pt-0.5">
                        <Badge
                          variant={isMvp ? "mvp" : "advanced"}
                          icon={
                            isMvp ? (
                              <Check className="size-3" strokeWidth={2} />
                            ) : undefined
                          }
                        >
                          {isMvp ? STRINGS.badges.mvp : STRINGS.badges.advanced}
                        </Badge>
                        <Badge
                          variant="default"
                          aria-label={STRINGS.featureCard.effortLabel(
                            item.effort
                          )}
                          title={STRINGS.featureCard.effortLabel(item.effort)}
                        >
                          {STRINGS.featureCard.effortShort(item.effort)}
                        </Badge>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        {/* Fitur tambahan */}
        <fieldset className="m-0 min-w-0 border-0 px-4 py-4 sm:px-5">
          <div className="mb-3 flex flex-col gap-0.5">
            <legend className="p-0 text-sm font-semibold text-text">
              {STRINGS.featureCard.extrasTitle}
            </legend>
            <p className="text-xs text-text-muted">
              {STRINGS.featureCard.extrasDescription}
            </p>
          </div>

          {extras.length > 0 ? (
            <div className="mb-3 flex flex-col gap-2">
              {extras.map((extra, index) => {
                const extraCheckboxId = `${baseId}-extra-${extra.localId}`;
                return (
                  <div
                    key={extra.localId}
                    className="flex items-start gap-2.5"
                  >
                    <span className="flex h-10 shrink-0 items-center">
                      <Checkbox
                        id={extraCheckboxId}
                        checked={extra.checked}
                        disabled={readOnly}
                        aria-label={STRINGS.featureCard.extrasCheckboxAria(index)}
                        onCheckedChange={(value) =>
                          handleToggleExtra(extra.localId, value === true)
                        }
                      />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <Input
                        value={extra.text}
                        maxLength={FEATURE_EXTRA_MAX_LENGTH}
                        disabled={readOnly}
                        placeholder={STRINGS.featureCard.extrasPlaceholder}
                        aria-label={STRINGS.featureCard.extrasInputAria(index)}
                        onChange={(event) =>
                          handleUpdateExtraText(extra.localId, event.target.value)
                        }
                      />
                      {extra.text.length > 0 ? (
                        <span className="self-end text-xs text-text-muted tabular-nums">
                          {STRINGS.featureCard.extraCharCount(
                            extra.text.length,
                            FEATURE_EXTRA_MAX_LENGTH
                          )}
                        </span>
                      ) : null}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={readOnly}
                      aria-label={STRINGS.featureCard.extrasRemoveAria(index)}
                      onClick={() => handleRemoveExtra(extra.localId)}
                    >
                      <Trash2
                        className="size-4 shrink-0"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : null}

          <Button
            variant="ghost"
            size="sm"
            disabled={readOnly}
            onClick={handleAddExtraRow}
          >
            <Plus className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>{STRINGS.featureCard.addExtraRow}</span>
          </Button>
        </fieldset>

        {/* Catatan untuk AI */}
        <div className="px-4 py-4 sm:px-5">
          <Textarea
            id={noteId}
            label={STRINGS.featureCard.noteLabel}
            hint={STRINGS.featureCard.noteHint}
            placeholder={STRINGS.featureCard.notePlaceholder}
            value={note}
            maxLength={FEATURE_NOTE_MAX_LENGTH}
            disabled={readOnly}
            rows={3}
            onChange={(event) => handleNoteChange(event.target.value)}
          />
        </div>
      </div>

      {/* Footer */}
      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 sm:px-5">
        <div className="min-w-0 flex-1">
          {submitError ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {submitError}
            </p>
          ) : !readOnly && selectedCount === 0 ? (
            <p className="text-xs text-text-muted">
              {STRINGS.featureCard.emptySelectionHint}
            </p>
          ) : null}
        </div>

        <Button
          variant="primary"
          size="md"
          loading={isSubmitting}
          disabled={readOnly || selectedCount === 0 || isSubmitting}
          onClick={() => {
            void handleSubmit();
          }}
        >
          {STRINGS.actions.send}
        </Button>
      </footer>
    </section>
  );
}

export interface FeatureChecklistSkeletonProps {
  progressLabel?: string | null;
  className?: string;
}

export function FeatureChecklistSkeleton({
  progressLabel,
  className,
}: FeatureChecklistSkeletonProps) {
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
              {STRINGS.featureCard.loadingTitle}
            </span>
          </div>
          <p className="text-xs text-text-muted">
            {progressLabel && progressLabel.trim().length > 0
              ? progressLabel
              : STRINGS.featureCard.loadingDefaultLabel}
          </p>
        </div>
        <Skeleton className="h-6 w-20" radius="full" />
      </div>

      <div className="flex flex-col divide-y divide-border p-4 sm:p-5">
        <div className="flex flex-col gap-3 pb-4">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
        <div className="flex flex-col gap-3 pt-4">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </section>
  );
}
