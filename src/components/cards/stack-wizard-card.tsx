"use client";

import * as React from "react";
import { Check, CloudCheck, Loader, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ApiClientError,
  runProjectAction,
  updateCardState,
} from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  areAllStackQuestionsAnswered,
  clampStackWizardIndex,
  countAnsweredStackQuestions,
  isStackQuestionAnswered,
  resolveStackAnswerLabel,
  sanitizeStackWizardAnswers,
  STACK_CUSTOM_MAX_LENGTH,
  STACK_CUSTOM_OPTION_VALUE,
  STACK_STATE_DEBOUNCE_MS,
  STACK_STATE_MAX_RETRIES,
  type StackAnswerEntry,
  type StackWizardPayload,
  type StackWizardState,
} from "@/types/stack";

type SaveStatus = "idle" | "saving" | "saved" | "retrying" | "error";

export interface StackWizardCardProps {
  projectId: string;
  messageId: string;
  payload: StackWizardPayload;
  initialState: StackWizardState;
  superseded?: boolean;
  disabled?: boolean;
  onSubmitted?: (messageId: string, answerCount: number) => void | Promise<void>;
  onUnauthorized?: () => void;
  className?: string;
}

function buildStateSnapshot(
  currentIndex: number,
  answers: Record<string, StackAnswerEntry>
): StackWizardState {
  return {
    currentIndex,
    answers,
    submitted: false,
  };
}

export function StackWizardCard({
  projectId,
  messageId,
  payload,
  initialState,
  superseded = false,
  disabled = false,
  onSubmitted,
  onUnauthorized,
  className,
}: StackWizardCardProps) {
  const totalQuestions = payload.questions.length;

  const [currentIndex, setCurrentIndex] = React.useState<number>(() =>
    clampStackWizardIndex(initialState.currentIndex, totalQuestions)
  );
  const [answers, setAnswers] = React.useState<Record<string, StackAnswerEntry>>(
    () => ({ ...initialState.answers })
  );
  const [localSubmitted, setLocalSubmitted] = React.useState<boolean>(false);
  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("idle");
  const [retryAttempt, setRetryAttempt] = React.useState<number>(0);
  const [isSubmitting, setIsSubmitting] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = React.useState<string>("");

  const mountedRef = React.useRef(true);
  const debounceTimerRef = React.useRef<number | null>(null);
  const retryTimerRef = React.useRef<number | null>(null);
  const saveAbortRef = React.useRef<AbortController | null>(null);
  const questionHeadingRef = React.useRef<HTMLHeadingElement | null>(null);
  const customInputRef = React.useRef<HTMLInputElement | null>(null);
  const shouldAnnounceRef = React.useRef(false);

  const submitted = localSubmitted || initialState.submitted === true;
  const readOnly = superseded || submitted || disabled;

  const latestStateRef = React.useRef<StackWizardState>(
    buildStateSnapshot(currentIndex, answers)
  );
  const lastSavedKeyRef = React.useRef<string>(
    JSON.stringify(buildStateSnapshot(currentIndex, answers))
  );

  const baseId = React.useId();
  const safeIndex = clampStackWizardIndex(currentIndex, totalQuestions);
  const activeQuestion = payload.questions[safeIndex];
  const isFirstQuestion = safeIndex === 0;
  const isLastQuestion = safeIndex === totalQuestions - 1;

  const activeAnswer = activeQuestion ? answers[activeQuestion.id] : undefined;
  const isCustomSelected = activeAnswer?.value === STACK_CUSTOM_OPTION_VALUE;
  const customText = isCustomSelected ? (activeAnswer?.custom ?? "") : "";
  const isCustomBlank = isCustomSelected && customText.trim().length === 0;

  const isCurrentAnswered = activeQuestion
    ? isStackQuestionAnswered(activeQuestion, activeAnswer)
    : false;
  const answeredCount = React.useMemo(
    () => countAnsweredStackQuestions(payload.questions, answers),
    [answers, payload.questions]
  );
  const allAnswered = React.useMemo(
    () => areAllStackQuestionsAnswered(payload.questions, answers),
    [answers, payload.questions]
  );

  const currentSnapshot = React.useMemo<StackWizardState>(
    () => buildStateSnapshot(safeIndex, answers),
    [answers, safeIndex]
  );

  React.useEffect(() => {
    latestStateRef.current = currentSnapshot;
  }, [currentSnapshot]);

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

  React.useEffect(() => {
    if (!shouldAnnounceRef.current) {
      return;
    }
    shouldAnnounceRef.current = false;
    questionHeadingRef.current?.focus();
  }, [safeIndex]);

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
    ((snapshot: StackWizardState, attempt?: number) => Promise<void>) | null
  >(null);

  const persistState = React.useCallback(
    async (snapshot: StackWizardState, attempt = 0): Promise<void> => {
      if (!mountedRef.current || superseded || submitted) {
        return;
      }
      saveAbortRef.current?.abort();
      const controller = new AbortController();
      saveAbortRef.current = controller;

      setSaveStatus(attempt > 0 ? "retrying" : "saving");
      setRetryAttempt(attempt);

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
        if (nextAttempt <= STACK_STATE_MAX_RETRIES) {
          setSaveStatus("retrying");
          setRetryAttempt(nextAttempt);
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            void persistStateRef.current?.(latestStateRef.current, nextAttempt);
          }, 1000 * nextAttempt);
          return;
        }

        setSaveStatus("error");
        setRetryAttempt(STACK_STATE_MAX_RETRIES);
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

  const scheduleAutosave = React.useCallback(
    (nextSnapshot: StackWizardState) => {
      if (readOnly) {
        return;
      }
      latestStateRef.current = nextSnapshot;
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
      }, STACK_STATE_DEBOUNCE_MS);
    },
    [clearScheduledTimers, persistState, readOnly]
  );

  const handleSelectOption = (questionId: string, value: string) => {
    if (readOnly || isSubmitting) {
      return;
    }
    setSubmitError(null);
    const existing = answers[questionId];
    const nextEntry: StackAnswerEntry =
      value === STACK_CUSTOM_OPTION_VALUE
        ? {
            value: STACK_CUSTOM_OPTION_VALUE,
            custom: existing?.value === STACK_CUSTOM_OPTION_VALUE ? (existing.custom ?? "") : "",
          }
        : { value };
    const nextAnswers = { ...answers, [questionId]: nextEntry };
    setAnswers(nextAnswers);
    scheduleAutosave(buildStateSnapshot(safeIndex, nextAnswers));
  };

  const handleCustomTextChange = (questionId: string, nextValue: string) => {
    if (readOnly || isSubmitting) {
      return;
    }
    setSubmitError(null);
    const clipped = nextValue.slice(0, STACK_CUSTOM_MAX_LENGTH);
    const nextAnswers: Record<string, StackAnswerEntry> = {
      ...answers,
      [questionId]: {
        value: STACK_CUSTOM_OPTION_VALUE,
        custom: clipped,
      },
    };
    setAnswers(nextAnswers);
    scheduleAutosave(buildStateSnapshot(safeIndex, nextAnswers));
  };

  const goToIndex = (targetIndex: number) => {
    const clamped = clampStackWizardIndex(targetIndex, totalQuestions);
    if (clamped === safeIndex) {
      return;
    }
    setSubmitError(null);
    shouldAnnounceRef.current = true;
    const nextQuestion = payload.questions[clamped];
    if (nextQuestion) {
      setLiveAnnouncement(
        STRINGS.stackWizard.questionAnnouncement(
          clamped + 1,
          totalQuestions,
          nextQuestion.title
        )
      );
    }
    setCurrentIndex(clamped);
    if (!readOnly) {
      scheduleAutosave(buildStateSnapshot(clamped, answers));
    }
  };

  const handleNext = () => {
    if (readOnly || isSubmitting || !isCurrentAnswered || isLastQuestion) {
      return;
    }
    goToIndex(safeIndex + 1);
  };

  const handleBack = () => {
    if (readOnly || isSubmitting || isFirstQuestion) {
      return;
    }
    goToIndex(safeIndex - 1);
  };

  const handleSubmit = async () => {
    if (readOnly || isSubmitting || !allAnswered) {
      return;
    }
    clearScheduledTimers();
    saveAbortRef.current?.abort();
    setIsSubmitting(true);
    setSubmitError(null);

    const sanitizedAnswers = sanitizeStackWizardAnswers(payload, answers);

    try {
      await runProjectAction(projectId, {
        action: "submit_stack_answers",
        messageId,
        answers: sanitizedAnswers,
      });
      if (!mountedRef.current) {
        return;
      }
      setLocalSubmitted(true);
      setSaveStatus("saved");
      await onSubmitted?.(messageId, totalQuestions);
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
          : STRINGS.stackWizard.submitError;
      setSubmitError(message);
    } finally {
      if (mountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const handleCustomKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    if (!isCurrentAnswered) {
      return;
    }
    if (isLastQuestion) {
      void handleSubmit();
    } else {
      handleNext();
    }
  };

  const renderSaveIndicator = () => {
    if (readOnly) {
      return null;
    }
    if (saveStatus === "saving") {
      return (
        <span className="inline-flex items-center gap-1 text-xs text-text-muted">
          <Loader
            className="size-3.5 shrink-0 motion-safe:animate-spinner"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{STRINGS.stackWizard.savingStatus}</span>
        </span>
      );
    }
    if (saveStatus === "retrying") {
      return (
        <span className="text-xs text-text-muted tabular-nums">
          {STRINGS.stackWizard.retryingStatus(
            retryAttempt,
            STACK_STATE_MAX_RETRIES
          )}
        </span>
      );
    }
    if (saveStatus === "error") {
      return (
        <span className="inline-flex items-center gap-2 text-xs text-danger">
          <span>{STRINGS.stackWizard.saveErrorStatus}</span>
          <button
            type="button"
            onClick={() => {
              void persistState(latestStateRef.current, 0);
            }}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 font-medium text-text underline underline-offset-2",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            )}
          >
            <RotateCcw className="size-3 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span>{STRINGS.stackWizard.saveRetryButton}</span>
          </button>
        </span>
      );
    }
    if (saveStatus === "saved") {
      return (
        <span className="inline-flex items-center gap-1 text-xs text-text-muted">
          <CloudCheck
            className="size-3.5 shrink-0 text-accent"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span>{STRINGS.stackWizard.savedStatus}</span>
        </span>
      );
    }
    return null;
  };

  if (!activeQuestion) {
    return null;
  }

  const questionTitleId = `${baseId}-q-${activeQuestion.id}`;
  const questionHelpId = `${baseId}-help-${activeQuestion.id}`;
  const customInputId = `${baseId}-custom-${activeQuestion.id}`;
  const customHintId = `${baseId}-custom-hint-${activeQuestion.id}`;

  return (
    <section
      aria-labelledby={questionTitleId}
      data-card-type="stack_wizard"
      data-superseded={superseded ? "true" : undefined}
      data-submitted={submitted ? "true" : undefined}
      className={cn(
        "flex w-full flex-col rounded-lg border border-border bg-surface text-text",
        superseded && "opacity-60",
        className
      )}
    >
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Ringkasan hanya-baca setelah jawaban dikirim */}
      {submitted ? (
        <>
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 md:px-6">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id={questionTitleId}
                  className="text-xl font-semibold text-text"
                >
                  {STRINGS.stackWizard.submittedSummaryTitle}
                </h3>
                {superseded ? (
                  <Badge variant="default">
                    {STRINGS.stackWizard.supersededBadge}
                  </Badge>
                ) : (
                  <Badge
                    variant="done"
                    icon={<Check className="size-3.5 shrink-0" strokeWidth={1.75} />}
                  >
                    {STRINGS.stackWizard.submittedBadge}
                  </Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-text-muted">
                {superseded
                  ? STRINGS.stackWizard.supersededHint
                  : STRINGS.stackWizard.submittedHint}
              </p>
            </div>
            <span className="text-xs font-medium text-text-muted tabular-nums">
              {STRINGS.stackWizard.answeredProgress(totalQuestions, totalQuestions)}
            </span>
          </header>

          <dl className="flex flex-col divide-y divide-border px-4 py-2 md:px-6">
            {payload.questions.map((question, idx) => {
              const label = resolveStackAnswerLabel(question, answers[question.id]);
              return (
                <div
                  key={question.id}
                  className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <dt className="text-sm text-text-muted">
                    <span className="mr-2 font-mono text-xs tabular-nums">
                      {idx + 1}.
                    </span>
                    {question.title}
                  </dt>
                  <dd className="text-sm font-semibold text-text sm:text-right">
                    {label || "-"}
                  </dd>
                </div>
              );
            })}
          </dl>
        </>
      ) : (
        <>
          {/* Header wizard interaktif */}
          <header className="flex flex-col gap-2 border-b border-border px-4 py-4 md:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  data-testid="stack-wizard-counter"
                  className="text-xs font-medium text-text-muted tabular-nums"
                >
                  {STRINGS.stackWizard.counter(safeIndex + 1, totalQuestions)}
                </span>
                {superseded ? (
                  <Badge variant="default">
                    {STRINGS.stackWizard.supersededBadge}
                  </Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                {renderSaveIndicator()}
                <span className="text-xs font-medium text-text-muted tabular-nums">
                  {STRINGS.stackWizard.answeredProgress(
                    answeredCount,
                    totalQuestions
                  )}
                </span>
              </div>
            </div>

            <h3
              ref={questionHeadingRef}
              id={questionTitleId}
              tabIndex={-1}
              className="text-xl font-semibold text-text focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {activeQuestion.title}
            </h3>

            {superseded ? (
              <p className="text-xs text-text-muted">
                {STRINGS.stackWizard.supersededHint}
              </p>
            ) : activeQuestion.help ? (
              <p id={questionHelpId} className="text-sm text-text-muted">
                {activeQuestion.help}
              </p>
            ) : null}
          </header>

          {/* Opsi radio */}
          <div className="px-4 py-4 md:px-6">
            <RadioGroup
              value={activeAnswer?.value ?? ""}
              onValueChange={(nextVal) => handleSelectOption(activeQuestion.id, nextVal)}
              aria-labelledby={questionTitleId}
              aria-describedby={activeQuestion.help ? questionHelpId : undefined}
              disabled={readOnly || isSubmitting}
              className="flex flex-col gap-2"
            >
              {activeQuestion.options.map((option) => {
                const isSelected = activeAnswer?.value === option.value;
                const optionId = `${baseId}-opt-${activeQuestion.id}-${option.value}`;
                return (
                  <div
                    key={option.value}
                    className={cn(
                      "rounded-md bg-surface transition-colors duration-150 ease-out",
                      isSelected
                        ? "border-2 border-primary bg-secondary"
                        : "border border-border-strong hover:bg-secondary",
                      (readOnly || isSubmitting) && "opacity-60"
                    )}
                  >
                    <RadioGroupItem
                      id={optionId}
                      value={option.value}
                      disabled={readOnly || isSubmitting}
                      containerClassName="w-full px-4 py-3 min-h-10 items-start"
                      label={
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-text">
                            {option.label}
                          </span>
                          {option.recommended ? (
                            <Badge variant="mvp">
                              {STRINGS.stackWizard.recommendedBadge}
                            </Badge>
                          ) : null}
                        </span>
                      }
                      description={option.description}
                    />
                  </div>
                );
              })}

              {/* Opsi "Lainnya" dengan input teks */}
              {activeQuestion.allowCustom ? (
                <div
                  className={cn(
                    "rounded-md bg-surface transition-colors duration-150 ease-out",
                    isCustomSelected
                      ? "border-2 border-primary bg-secondary"
                      : "border border-border-strong hover:bg-secondary",
                    (readOnly || isSubmitting) && "opacity-60"
                  )}
                >
                  <RadioGroupItem
                    id={`${baseId}-opt-${activeQuestion.id}-custom`}
                    value={STACK_CUSTOM_OPTION_VALUE}
                    disabled={readOnly || isSubmitting}
                    containerClassName="w-full px-4 py-3 min-h-10 items-start"
                    label={STRINGS.stackWizard.customOptionLabel}
                    description={STRINGS.stackWizard.customOptionDescription}
                  />

                  {isCustomSelected ? (
                    <div className="px-4 pb-3">
                      <label htmlFor={customInputId} className="sr-only">
                        {STRINGS.stackWizard.customInputLabel(activeQuestion.title)}
                      </label>
                      <Input
                        ref={customInputRef}
                        id={customInputId}
                        value={customText}
                        maxLength={STACK_CUSTOM_MAX_LENGTH}
                        disabled={readOnly || isSubmitting}
                        placeholder={STRINGS.stackWizard.customInputPlaceholder}
                        aria-invalid={isCustomBlank ? "true" : undefined}
                        aria-describedby={customHintId}
                        onChange={(event) =>
                          handleCustomTextChange(
                            activeQuestion.id,
                            event.target.value
                          )
                        }
                        onKeyDown={handleCustomKeyDown}
                      />
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p
                          id={customHintId}
                          className={cn(
                            "text-xs",
                            isCustomBlank ? "text-text" : "text-text-muted"
                          )}
                        >
                          {isCustomBlank
                            ? STRINGS.stackWizard.customRequiredHint
                            : " "}
                        </p>
                        <span className="text-xs text-text-muted tabular-nums">
                          {STRINGS.stackWizard.customCharCount(
                            customText.length,
                            STACK_CUSTOM_MAX_LENGTH
                          )}
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </RadioGroup>
          </div>

          {/* Footer navigasi wizard */}
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 md:px-6">
            <div className="min-w-0 flex-1">
              {submitError ? (
                <p role="alert" className="text-xs font-medium text-danger">
                  {submitError}
                </p>
              ) : !isCurrentAnswered ? (
                <p className="text-xs text-text-muted">
                  {isCustomBlank
                    ? STRINGS.stackWizard.customRequiredHint
                    : STRINGS.stackWizard.answerRequiredHint}
                </p>
              ) : isLastQuestion && !allAnswered ? (
                <p className="text-xs text-text-muted">
                  {STRINGS.stackWizard.incompleteAllHint}
                </p>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="md"
                disabled={isFirstQuestion || readOnly || isSubmitting}
                onClick={handleBack}
              >
                {STRINGS.common.back}
              </Button>

              {isLastQuestion ? (
                <Button
                  variant="primary"
                  size="md"
                  loading={isSubmitting}
                  disabled={readOnly || isSubmitting || !allAnswered}
                  onClick={() => {
                    void handleSubmit();
                  }}
                >
                  {STRINGS.actions.submitAnswers}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  disabled={readOnly || isSubmitting || !isCurrentAnswered}
                  onClick={handleNext}
                >
                  {STRINGS.actions.next}
                </Button>
              )}
            </div>
          </footer>
        </>
      )}
    </section>
  );
}

export interface StackWizardSkeletonProps {
  progressLabel?: string | null;
  className?: string;
}

export function StackWizardSkeleton({
  progressLabel,
  className,
}: StackWizardSkeletonProps) {
  return (
    <section
      aria-busy="true"
      aria-live="polite"
      className={cn(
        "flex w-full flex-col rounded-lg border border-border bg-surface",
        className
      )}
    >
      <div className="flex flex-col gap-2 border-b border-border px-4 py-4 md:px-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Loader
              className="size-4 shrink-0 text-text-muted motion-safe:animate-spinner"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span className="text-sm font-semibold text-text">
              {STRINGS.stackWizard.loadingTitle}
            </span>
          </div>
          <Skeleton className="h-4 w-16" />
        </div>
        <p className="text-xs text-text-muted">
          {progressLabel && progressLabel.trim().length > 0
            ? progressLabel
            : STRINGS.stackWizard.loadingDefaultLabel}
        </p>
      </div>

      <div className="flex flex-col gap-2 px-4 py-4 md:px-6">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </section>
  );
}
