"use client";

import * as React from "react";
import { ArrowUp, CircleAlert, Loader, Square } from "lucide-react";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  ATTACHMENT_LIMITS,
  type ClientAttachmentItem,
} from "@/types/attachments";
import type { ModelRecord } from "@/types/models";
import { PROMPT_MAX_LENGTH } from "@/types/project";
import {
  estimateTokensClientSafe,
  PROMPT_TOKEN_DISPLAY_THRESHOLD,
} from "@/lib/token-estimate";
import { countLogicalAttachmentSlots } from "@/lib/video-frames";
import { AttachMenu } from "./attach-menu";
import { AttachmentChip } from "./attachment-chip";
import { FrameGroupChip } from "./frame-group-chip";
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
  attachments?: ClientAttachmentItem[];
  onFilesSelected?: (files: File[]) => void;
  onVideoSelected?: (file: File) => void;
  onRemoveAttachment?: (localId: string) => void;
  onRemoveFrameGroup?: (frameGroup: string) => void;
  gatewayConfigured?: boolean;
  speechLang?: string;
  transcriptionModel?: string;
  onUnauthorized?: () => void;
  submitting?: boolean;
  streaming?: boolean;
  onStop?: () => void;
  error?: string | null;
  placeholder?: string;
  variant?: PromptBoxVariant;
  autoFocus?: boolean;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  className?: string;
}

type AttachmentDisplayEntry =
  | { type: "single"; item: ClientAttachmentItem }
  | { type: "group"; frameGroup: string; items: ClientAttachmentItem[] };

function groupAttachmentsForDisplay(
  attachments: ReadonlyArray<ClientAttachmentItem>
): AttachmentDisplayEntry[] {
  const entries: AttachmentDisplayEntry[] = [];
  const groupIndex = new Map<string, number>();

  for (const item of attachments) {
    const group = item.frameGroup?.trim();
    if (group) {
      const existingIdx = groupIndex.get(group);
      if (existingIdx !== undefined) {
        const entry = entries[existingIdx];
        if (entry && entry.type === "group") {
          entry.items.push(item);
        }
      } else {
        groupIndex.set(group, entries.length);
        entries.push({ type: "group", frameGroup: group, items: [item] });
      }
    } else {
      entries.push({ type: "single", item });
    }
  }

  return entries;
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
  attachments = [],
  onFilesSelected,
  onVideoSelected,
  onRemoveAttachment,
  onRemoveFrameGroup,
  gatewayConfigured = true,
  speechLang,
  transcriptionModel,
  onUnauthorized,
  submitting = false,
  streaming = false,
  onStop,
  error = null,
  placeholder = STRINGS.home.placeholder,
  variant = "home",
  autoFocus = false,
  textareaRef: externalTextareaRef,
  className,
}: PromptBoxProps) {
  const internalTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = externalTextareaRef ?? internalTextareaRef;
  const errorId = React.useId();
  const dragDepthRef = React.useRef(0);
  const [isDragging, setIsDragging] = React.useState(false);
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
  }, [textareaRef, value]);

  const activeModel = React.useMemo(
    () => models.find((model) => model.id === selectedModelId) ?? null,
    [models, selectedModelId]
  );
  const modelSupportsImage = activeModel?.supportsImage ?? false;

  const readyAttachments = attachments.filter((item) => item.status === "ready");
  const hasUploadingAttachment = attachments.some(
    (item) => item.status === "uploading"
  );
  const hasReadyImage = readyAttachments.some(
    (item) => item.kind === "image" || item.kind === "frame"
  );
  const isImageBlockedByModel = hasReadyImage && !modelSupportsImage;
  const activeAttachmentCount = React.useMemo(
    () => countLogicalAttachmentSlots(attachments),
    [attachments]
  );
  const displayEntries = React.useMemo(
    () => groupAttachmentsForDisplay(attachments),
    [attachments]
  );

  const charCount = value.length;
  const exceedsMaxLength = charCount > PROMPT_MAX_LENGTH;
  const hasContent = value.trim().length > 0 || readyAttachments.length > 0;
  const canSubmit =
    gatewayConfigured &&
    hasContent &&
    !hasUploadingAttachment &&
    !isImageBlockedByModel &&
    !exceedsMaxLength &&
    !submitting &&
    !streaming;

  const displayedError =
    error ??
    (isImageBlockedByModel
      ? STRINGS.attachments.imageBlockedByModelError
      : exceedsMaxLength
        ? STRINGS.promptBox.maxLengthError(PROMPT_MAX_LENGTH)
        : null);

  const showCharCount = charCount >= CHAR_COUNTER_THRESHOLD;
  const estimatedPromptTokens = React.useMemo(() => {
    if (charCount < PROMPT_TOKEN_DISPLAY_THRESHOLD) {
      return 0;
    }
    return estimateTokensClientSafe(value);
  }, [charCount, value]);
  const showTokenEstimate =
    estimatedPromptTokens > PROMPT_TOKEN_DISPLAY_THRESHOLD;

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

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!onFilesSelected || submitting) {
      return;
    }
    const items = event.clipboardData?.items;
    if (!items || items.length === 0) {
      return;
    }
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const entry = items[i];
      if (entry && entry.kind === "file" && entry.type.startsWith("image/")) {
        const file = entry.getAsFile();
        if (file) {
          imageFiles.push(file);
        }
      }
    }
    if (imageFiles.length > 0) {
      event.preventDefault();
      onFilesSelected(imageFiles);
    }
  };

  const hasDraggedFiles = (event: React.DragEvent<HTMLDivElement>) =>
    Array.from(event.dataTransfer?.types ?? []).includes("Files");

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected || submitting || !hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected || submitting || !hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected || !hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!onFilesSelected || submitting || !hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);

    const droppedFiles = Array.from(event.dataTransfer.files ?? []);
    if (droppedFiles.length > 0) {
      onFilesSelected(droppedFiles);
    }
  };

  return (
    <form
      onSubmit={handleFormSubmit}
      className={cn("flex w-full flex-col gap-2", className)}
      noValidate
    >
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "relative flex w-full flex-col justify-between rounded-xl border bg-surface transition-colors duration-150 ease-out",
          variant === "home"
            ? "min-h-prompt-home shadow-prompt"
            : "min-h-prompt-workspace",
          isDragging
            ? "border-accent bg-accent-subtle"
            : displayedError
              ? "border-danger focus-within:border-danger"
              : "border-border-strong focus-within:border-accent"
        )}
      >
        {isDragging ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-accent-subtle/90 text-sm font-medium text-text">
            {STRINGS.attachments.dropHint}
          </div>
        ) : null}

        {displayEntries.length > 0 ? (
          <div
            role="list"
            aria-label={STRINGS.attachments.listLabel}
            className="flex gap-2 overflow-x-auto px-3 pt-3"
          >
            {displayEntries.map((entry) => {
              if (entry.type === "group") {
                const hasReadyGroupFrame = entry.items.some(
                  (item) => item.status === "ready"
                );
                return (
                  <div key={`group-${entry.frameGroup}`} role="listitem">
                    <FrameGroupChip
                      frameGroup={entry.frameGroup}
                      frames={entry.items}
                      onRemoveGroup={(group) => {
                        if (onRemoveFrameGroup) {
                          onRemoveFrameGroup(group);
                        } else {
                          for (const item of entry.items) {
                            onRemoveAttachment?.(item.localId);
                          }
                        }
                      }}
                      onRemoveFrame={
                        onRemoveAttachment
                          ? (id) => onRemoveAttachment(id)
                          : undefined
                      }
                      unsupportedByModel={
                        hasReadyGroupFrame && !modelSupportsImage
                      }
                      disabled={submitting}
                    />
                  </div>
                );
              }

              const item = entry.item;
              const isItemImage =
                item.kind === "image" || item.kind === "frame";
              return (
                <div key={item.localId} role="listitem">
                  <AttachmentChip
                    item={item}
                    onRemove={(id) => onRemoveAttachment?.(id)}
                    unsupportedByModel={
                      isItemImage &&
                      item.status === "ready" &&
                      !modelSupportsImage
                    }
                    disabled={submitting}
                  />
                </div>
              );
            })}
          </div>
        ) : null}

        <label htmlFor="rencanaku-prompt-input" className="sr-only">
          {STRINGS.promptBox.inputLabel}
        </label>
        <textarea
          ref={textareaRef}
          id="rencanaku-prompt-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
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
            <AttachMenu
              disabled={submitting}
              modelSupportsImage={modelSupportsImage}
              attachmentCount={activeAttachmentCount}
              maxAttachments={ATTACHMENT_LIMITS.maxPerMessage}
              onFilesSelected={onFilesSelected}
              onVideoSelected={onVideoSelected}
            />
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
            <MicButton
              value={value}
              onValueChange={onChange}
              textareaRef={textareaRef}
              speechLang={speechLang}
              transcriptionModel={transcriptionModel}
              maxLength={PROMPT_MAX_LENGTH}
              disabled={submitting}
              onUnauthorized={onUnauthorized}
            />
            {streaming ? (
              <button
                type="button"
                onClick={onStop}
                aria-label={STRINGS.actions.stop}
                className={cn(
                  "inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 ease-out",
                  "hover:opacity-90 active:opacity-80",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                )}
              >
                <Square
                  className="size-4 shrink-0 fill-current"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </button>
            ) : (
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
            )}
          </div>
        </div>
      </div>

      {displayedError ||
      showCharCount ||
      showTokenEstimate ||
      !gatewayConfigured ? (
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

          {showTokenEstimate || showCharCount ? (
            <div className="ml-auto flex items-center gap-3 text-xs tabular-nums">
              {showTokenEstimate ? (
                <span className="text-text-muted">
                  {STRINGS.promptBox.tokenEstimate(
                    estimatedPromptTokens.toLocaleString("id-ID")
                  )}
                </span>
              ) : null}
              {showCharCount ? (
                <span
                  className={cn(
                    exceedsMaxLength ? "text-danger" : "text-text-muted"
                  )}
                >
                  {STRINGS.promptBox.characterCount(
                    charCount,
                    PROMPT_MAX_LENGTH
                  )}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
