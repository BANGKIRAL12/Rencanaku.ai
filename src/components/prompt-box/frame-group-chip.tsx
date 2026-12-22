"use client";

import * as React from "react";
import { ChevronDown, Video, X } from "lucide-react";
import { Popover as RadixPopover } from "radix-ui";
import { formatFileSize, formatTokenEstimate } from "@/lib/format";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { ClientAttachmentItem } from "@/types/attachments";

export interface FrameGroupChipProps {
  frameGroup: string;
  frames: ClientAttachmentItem[];
  onRemoveGroup: (frameGroup: string) => void;
  onRemoveFrame?: (localId: string) => void;
  unsupportedByModel?: boolean;
  disabled?: boolean;
  className?: string;
}

function extractTimestampRange(frames: ReadonlyArray<ClientAttachmentItem>): string | null {
  const matchFirst = frames[0]?.frameLabel?.match(/\((\d{2,}:\d{2})\)/);
  const matchLast = frames[frames.length - 1]?.frameLabel?.match(/\((\d{2,}:\d{2})\)/);
  if (!matchFirst?.[1]) {
    return null;
  }
  if (!matchLast?.[1] || matchFirst[1] === matchLast[1]) {
    return matchFirst[1];
  }
  return `${matchFirst[1]}–${matchLast[1]}`;
}

export function FrameGroupChip({
  frameGroup,
  frames,
  onRemoveGroup,
  onRemoveFrame,
  unsupportedByModel = false,
  disabled = false,
  className,
}: FrameGroupChipProps) {
  const [open, setOpen] = React.useState(false);

  const count = frames.length;
  const totalBytes = frames.reduce((sum, item) => sum + item.sizeBytes, 0);
  const totalTokens = frames.reduce((sum, item) => sum + item.tokenEstimate, 0);
  const firstThumb = frames.find((item) => Boolean(item.thumbUrl))?.thumbUrl ?? null;
  const timestampRange = extractTimestampRange(frames);

  const metaParts: string[] = [];
  if (timestampRange) {
    metaParts.push(timestampRange);
  }
  metaParts.push(formatFileSize(totalBytes));
  metaParts.push(formatTokenEstimate(totalTokens));

  return (
    <div
      className={cn(
        "flex h-14 shrink-0 items-center gap-2 rounded-md border bg-surface px-2 text-text transition-colors duration-150 ease-out",
        unsupportedByModel ? "border-warning" : "border-border",
        className
      )}
    >
      <RadixPopover.Root open={open} onOpenChange={setOpen}>
        <RadixPopover.Trigger asChild>
          <button
            type="button"
            aria-expanded={open}
            aria-label={STRINGS.videoFrames.groupToggleAria(count, open)}
            className={cn(
              "flex h-10 min-w-0 cursor-pointer items-center gap-2 rounded-md pr-1 text-left transition-colors duration-150 ease-out",
              "hover:bg-secondary",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            )}
          >
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-item bg-secondary">
              {firstThumb ? (
                // eslint-disable-next-line @next/next/no-img-element -- API endpoint memerlukan cookie sesi dan sudah diperkecil server (sharp 80x80 WebP)
                <img
                  src={firstThumb}
                  alt={STRINGS.videoFrames.groupChipTitle(count)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Video
                  className="size-4 shrink-0 text-text-muted"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              )}
            </div>

            <div className="flex min-w-0 max-w-model-label flex-col justify-center">
              <span className="truncate text-label font-medium text-text">
                {STRINGS.videoFrames.groupChipTitle(count)}
              </span>
              <span className="truncate text-xs text-text-muted tabular-nums">
                {metaParts.join(" · ")}
              </span>
            </div>

            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-text-muted transition-transform duration-150 ease-out",
                open && "rotate-180"
              )}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </button>
        </RadixPopover.Trigger>

        <RadixPopover.Portal>
          <RadixPopover.Content
            align="start"
            side="top"
            sideOffset={8}
            collisionPadding={16}
            className={cn(
              "model-popover z-popover flex flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-surface p-3 text-text",
              "data-[state=open]:motion-safe:animate-popover-in"
            )}
          >
            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
              <span className="text-label font-medium text-text">
                {STRINGS.videoFrames.groupChipTitle(count)}
              </span>
              <span className="text-xs text-text-muted tabular-nums">
                {formatFileSize(totalBytes)} · {formatTokenEstimate(totalTokens)}
              </span>
            </div>

            <ul
              aria-label={STRINGS.videoFrames.groupListLabel(count)}
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {frames.map((frame) => {
                const label = frame.frameLabel ?? frame.filename;
                return (
                  <li
                    key={frame.localId}
                    className="flex items-center gap-2 rounded-md border border-border bg-surface p-1"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-item bg-secondary">
                      {frame.thumbUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element -- API endpoint memerlukan cookie sesi dan sudah diperkecil server (sharp 80x80 WebP)
                        <img
                          src={frame.thumbUrl}
                          alt={label}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Video
                          className="size-4 text-text-muted"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-mono text-xs text-text tabular-nums">
                        {label}
                      </span>
                      <span className="truncate text-xs text-text-muted tabular-nums">
                        {formatFileSize(frame.sizeBytes)} ·{" "}
                        {formatTokenEstimate(frame.tokenEstimate)}
                      </span>
                    </div>
                    {onRemoveFrame ? (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => onRemoveFrame(frame.localId)}
                        aria-label={STRINGS.videoFrames.removeFrameAria(label)}
                        className={cn(
                          "inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 ease-out",
                          "hover:bg-secondary hover:text-text active:bg-border",
                          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                          "disabled:cursor-not-allowed disabled:opacity-40"
                        )}
                      >
                        <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </RadixPopover.Content>
        </RadixPopover.Portal>
      </RadixPopover.Root>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onRemoveGroup(frameGroup)}
        aria-label={STRINGS.videoFrames.groupRemoveAria(count)}
        className={cn(
          "inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 ease-out",
          "hover:bg-secondary hover:text-text active:bg-border",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          "disabled:cursor-not-allowed disabled:opacity-40"
        )}
      >
        <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}
