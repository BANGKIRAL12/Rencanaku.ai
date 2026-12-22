"use client";

import * as React from "react";
import { ArrowUp, CircleAlert, Loader } from "lucide-react";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { PROMPT_MAX_LENGTH } from "@/types/project";
import type { ModelRecord } from "@/types/models";
import { AttachMenu } from "./attach-menu";
import { MicButton } from "./mic-button";
import { ModelCombobox } from "./model-combobox";

export type PromptBoxVariant = "home" | "workspace";

export interface PromptBoxProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  models: ModelRecord[];
  selectedModelId: string | null;
  onModelChange: (modelId: string) => void;
  modelsLoading?: boolean;
  modelsError?: string | null;
  onRetryModels?: () => void;
  gatewayConfigured?: boolean;
  submitting?: boolean;
  error?: string | null;
  placeholder?: string;
  variant?: PromptBoxVariant;
  autoFocus?: boolean;
  className?: string;
}

const CHAR_COUNTER_THRESHOLD = 18000;

export function PromptBox({
  value,
  onChange,
  onSubmit,
  models,
  selectedModelId,
  onModelChange,
  modelsLoading = false,
  modelsError = null,
  onRetryModels,
  gatewayConfigured = true,
  submitting = false,
  error = null,
  placeholder = STRINGS.home.placeholder,
  variant = "home",
  autoFocus = false,
  className,
}: PromptBoxProps) {
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const errorId = React.useId();
  const [isTouchDevice, setIsTouchDevice] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) {
      return;
    }
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setIsTouchDevice(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    return undefined;
  }, []);

  React.useEffect(() => {
    const element = textareaRef.current;
    if (!element) {
      return;
    }
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  const charCount = value.length;
  const exceedsMaxLength = charCount > PROMPT_MAX_LENGTH;
  const trimmedEmpty = value.trim().length === 0;
  const canSubmit =
    gatewayConfigured && !trimmedEmpty && !exceedsMaxLength && !submitting;

  const displayedError =
    error ??
    (exceedsMaxLength ? STRINGS.promptBox.maxLengthError(PROMPT_MAX_LENGTH) : null);

  const showCharCount = charCount >= CHAR_COUNTER_THRESHOLD;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter") {
      return;
    }
    if (event.nativeEvent.isComposing) {
      return;
    }
    if (isTouchDevice || event.shiftKey) {
      return;
    }
    event.preventDefault();
    if (canSubmit) {
      onSubmit();
    }
  };

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (canSubmit) {
      onSubmit();
    }
  };

  return (
    <form
      onSubmit={handleFormSubmit}
      className={cn("flex w-full flex-col gap-2", className)}
      noValidate
    >
      <div
        className={cn(
          "flex w-full flex-col justify-between rounded-xl border bg-surface transition-colors duration-150 ease-out",
          variant === "home"
            ? "min-h-prompt-home shadow-prompt"
            : "min-h-prompt-workspace",
          displayedError
            ? "border-danger focus-within:border-danger"
            : "border-border-strong focus-within:border-accent"
        )}
      >
        <label htmlFor="rencanaku-prompt-input" className="sr-only">
          {STRINGS.promptBox.inputLabel}
        </label>
        <textarea
          ref={textareaRef}
          id="rencanaku-prompt-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={variant === "home" ? 2 : 1}
          maxLength={PROMPT_MAX_LENGTH}
          autoFocus={autoFocus}
          disabled={submitting}
          aria-invalid={displayedError ? "true" : undefined}
          aria-describedby={displayedError ? errorId : undefined}
          className={cn(
            "max-h-prompt-input w-full resize-none overflow-y-auto bg-transparent p-4 text-base text-text placeholder:text-text-muted focus:outline-none",
            "disabled:cursor-not-allowed disabled:opacity-60"
          )}
        />

        <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3 py-2">
          <div className="flex min-w-0 items-center gap-1">
            <AttachMenu disabled={submitting} />
            <ModelCombobox
              models={models}
              value={selectedModelId}
              onChange={onModelChange}
              loading={modelsLoading}
              error={modelsError}
              onRetry={onRetryModels}
              disabled={submitting}
              gatewayConfigured={gatewayConfigured}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <MicButton />
            <button
              type="submit"
              disabled={!canSubmit}
              aria-busy={submitting || undefined}
              aria-label={
                submitting
                  ? STRINGS.promptBox.sendingAria
                  : STRINGS.promptBox.sendAria
              }
              className={cn(
                "inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 ease-out",
                "hover:opacity-90 active:opacity-80",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                "disabled:cursor-not-allowed disabled:opacity-40"
              )}
            >
              {submitting ? (
                <Loader
                  className="size-4 shrink-0 motion-safe:animate-spinner"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <ArrowUp
                  className="size-5 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </div>
      </div>

      {displayedError || showCharCount || !gatewayConfigured ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          {displayedError ? (
            <p
              id={errorId}
              role="alert"
              className="flex items-center gap-1 text-xs text-danger"
            >
              <CircleAlert
                className="size-4 shrink-0"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <span>{displayedError}</span>
            </p>
          ) : !gatewayConfigured ? (
            <p className="text-xs text-text-muted">
              {STRINGS.promptBox.gatewayRequiredHint}
            </p>
          ) : (
            <span />
          )}

          {showCharCount ? (
            <span
              className={cn(
                "ml-auto text-xs tabular-nums",
                exceedsMaxLength ? "text-danger" : "text-text-muted"
              )}
            >
              {STRINGS.promptBox.characterCount(charCount, PROMPT_MAX_LENGTH)}
            </span>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
