"use client";

import * as React from "react";
import { Video } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatFileSize } from "@/lib/format";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  clampFrameCount,
  isValidFrameCount,
  type VideoFrameProgress,
} from "@/lib/video-frames";
import { ATTACHMENT_LIMITS } from "@/types/attachments";

export type FrameExtractDialogPhase =
  | "configure"
  | "processing"
  | "cancelling"
  | "error";

export interface FrameExtractDialogProps {
  open: boolean;
  file: File | null;
  defaultFrameCount: number;
  phase: FrameExtractDialogPhase;
  progress: VideoFrameProgress | null;
  errorMessage: string | null;
  onConfirm: (frameCount: number) => void;
  onCancel: () => void;
  onClose: () => void;
}

export function FrameExtractDialog({
  open,
  file,
  defaultFrameCount,
  phase,
  progress,
  errorMessage,
  onConfirm,
  onCancel,
  onClose,
}: FrameExtractDialogProps) {
  const safeDefault = clampFrameCount(defaultFrameCount);
  const [frameCountInput, setFrameCountInput] = React.useState(
    String(safeDefault)
  );
  const [inputError, setInputError] = React.useState<string | undefined>();

  const isBusy = phase === "processing" || phase === "cancelling";
  const progressTotal = progress?.total ?? safeDefault;
  const progressCurrent = progress?.current ?? 0;
  const progressPercent =
    progressTotal > 0
      ? Math.min(100, Math.round((progressCurrent / progressTotal) * 100))
      : 0;

  const progressText = progress
    ? progress.phase === "uploading"
      ? STRINGS.videoFrames.uploadingProgress(
          progress.current,
          progress.total,
          progress.label
        )
      : STRINGS.videoFrames.extractingProgress(
          progress.current,
          progress.total,
          progress.label
        )
    : STRINGS.common.loading;

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) {
      return;
    }

    const parsed = Number(frameCountInput.trim());
    if (!frameCountInput.trim() || !isValidFrameCount(parsed)) {
      setInputError(STRINGS.videoFrames.frameCountRangeError);
      return;
    }

    setInputError(undefined);
    onConfirm(parsed);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      return;
    }
    if (phase === "processing") {
      onCancel();
      return;
    }
    if (phase === "cancelling") {
      return;
    }
    onClose();
  };

  const handleCancelClick = () => {
    if (phase === "processing") {
      onCancel();
    } else if (phase !== "cancelling") {
      onClose();
    }
  };

  return (
    <RadixDialog.Root open={open} onOpenChange={handleOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cn(
            "fixed inset-0 z-dialog bg-overlay",
            "data-[state=open]:motion-safe:animate-scrim-in data-[state=closed]:motion-safe:animate-scrim-out"
          )}
        />
        <RadixDialog.Content
          onEscapeKeyDown={(event) => {
            if (phase === "cancelling") {
              event.preventDefault();
            }
          }}
          onPointerDownOutside={(event) => {
            if (isBusy) {
              event.preventDefault();
            }
          }}
          onInteractOutside={(event) => {
            if (isBusy) {
              event.preventDefault();
            }
          }}
          className={cn(
            "fixed top-1/2 left-1/2 z-dialog w-full max-w-dialog -translate-x-1/2 -translate-y-1/2",
            "px-4 sm:px-0 focus-visible:outline-none"
          )}
        >
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
            <div className="flex flex-col gap-2">
              <RadixDialog.Title className="text-xl font-semibold text-text">
                {isBusy
                  ? STRINGS.videoFrames.extractingTitle
                  : STRINGS.videoFrames.dialogTitle}
              </RadixDialog.Title>
              <RadixDialog.Description className="text-sm text-text-muted">
                {file
                  ? STRINGS.videoFrames.dialogDescription(file.name)
                  : STRINGS.videoFrames.frameSpecHint}
              </RadixDialog.Description>
            </div>

            {file ? (
              <div className="flex items-center gap-3 rounded-md border border-border bg-secondary px-3 py-2">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-item bg-surface text-text-muted">
                  <Video className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium text-text">
                    {file.name}
                  </span>
                  <span className="text-xs text-text-muted tabular-nums">
                    {formatFileSize(file.size)} · {STRINGS.videoFrames.frameSpecHint}
                  </span>
                </div>
              </div>
            ) : null}

            {phase === "configure" ? (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
                <Input
                  name="videoFrameCount"
                  type="number"
                  inputMode="numeric"
                  min={ATTACHMENT_LIMITS.minFramesPerVideo}
                  max={ATTACHMENT_LIMITS.maxFramesPerVideo}
                  step={1}
                  autoFocus
                  className="tabular-nums"
                  label={STRINGS.videoFrames.frameCountLabel}
                  hint={STRINGS.videoFrames.frameCountHint}
                  value={frameCountInput}
                  onChange={(event) => {
                    setFrameCountInput(event.target.value);
                    if (inputError) {
                      setInputError(undefined);
                    }
                  }}
                  error={inputError}
                />

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleCancelClick}
                  >
                    {STRINGS.videoFrames.cancelButton}
                  </Button>
                  <Button type="submit" variant="primary">
                    {STRINGS.videoFrames.startButton}
                  </Button>
                </div>
              </form>
            ) : null}

            {isBusy ? (
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-text-muted">
                    <span aria-live="polite" className="truncate">
                      {phase === "cancelling"
                        ? STRINGS.videoFrames.cleaningUp
                        : progressText}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {progressPercent}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={progressTotal}
                    aria-valuenow={progressCurrent}
                    aria-label={STRINGS.videoFrames.extractingTitle}
                    className="h-2 w-full overflow-hidden rounded-full bg-secondary"
                  >
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-150 ease-out"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="secondary"
                    loading={phase === "cancelling"}
                    disabled={phase === "cancelling"}
                    onClick={handleCancelClick}
                  >
                    {phase === "cancelling"
                      ? STRINGS.videoFrames.cleaningUp
                      : STRINGS.videoFrames.cancelButton}
                  </Button>
                </div>
              </div>
            ) : null}

            {phase === "error" ? (
              <div className="flex flex-col gap-4">
                <Banner variant="danger">
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-text">
                      {STRINGS.videoFrames.errorTitle}
                    </span>
                    <span className="text-sm text-text">
                      {errorMessage ?? STRINGS.videoFrames.unsupportedCodecError}
                    </span>
                  </div>
                </Banner>

                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="primary" onClick={onClose}>
                    {STRINGS.common.close}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
