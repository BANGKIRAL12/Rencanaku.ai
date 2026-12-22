"use client";

import * as React from "react";
import { CircleAlert, FileText, Loader, X } from "lucide-react";
import { formatFileSize, formatTokenEstimate } from "@/lib/format";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { ClientAttachmentItem } from "@/types/attachments";

export interface AttachmentChipProps {
  item: ClientAttachmentItem;
  onRemove: (localId: string) => void;
  unsupportedByModel?: boolean;
  disabled?: boolean;
  className?: string;
}

export function AttachmentChip({
  item,
  onRemove,
  unsupportedByModel = false,
  disabled = false,
  className,
}: AttachmentChipProps) {
  const isImage = item.kind === "image" || item.kind === "frame";
  const isUploading = item.status === "uploading";
  const isError = item.status === "error";

  const metaParts: string[] = [];
  if (isUploading) {
    metaParts.push(STRINGS.attachments.uploading);
  } else if (isError) {
    metaParts.push(item.error ?? STRINGS.attachments.uploadError);
  } else {
    metaParts.push(formatFileSize(item.sizeBytes));
    metaParts.push(formatTokenEstimate(item.tokenEstimate));
    if (item.truncated) {
      metaParts.push(STRINGS.attachments.truncatedLabel);
    }
  }

  return (
    <div
      className={cn(
        "flex h-14 shrink-0 items-center gap-2 rounded-md border bg-surface px-2 text-text transition-colors duration-150 ease-out",
        isError
          ? "border-danger"
          : unsupportedByModel
            ? "border-warning"
            : "border-border",
        className
      )}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-item bg-secondary">
        {isUploading ? (
          <Loader
            className="size-4 shrink-0 text-text-muted motion-safe:animate-spinner"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        ) : isError ? (
          <CircleAlert
            className="size-4 shrink-0 text-danger"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        ) : isImage && item.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- API endpoint memerlukan cookie sesi dan sudah diperkecil server (sharp 80x80 WebP)
          <img
            src={item.thumbUrl}
            alt={item.filename}
            className="h-full w-full object-cover"
          />
        ) : (
          <FileText
            className="size-4 shrink-0 text-text-muted"
            strokeWidth={1.5}
            aria-hidden="true"
          />
        )}
      </div>

      <div className="flex min-w-0 max-w-model-label flex-col justify-center">
        <span className="truncate text-label font-medium text-text">
          {item.filename}
        </span>
        <span
          className={cn(
            "truncate text-xs tabular-nums",
            isError ? "text-danger" : "text-text-muted"
          )}
        >
          {metaParts.join(" · ")}
        </span>
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => onRemove(item.localId)}
        aria-label={STRINGS.attachments.removeAria(item.filename)}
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
