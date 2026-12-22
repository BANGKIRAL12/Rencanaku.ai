"use client";

import * as React from "react";
import { FileText, Image as ImageIcon, Plus, Video } from "lucide-react";
import { Popover as RadixPopover, Tooltip as RadixTooltip } from "radix-ui";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  ATTACHMENT_LIMITS,
  DOCUMENT_FILE_ACCEPT,
  IMAGE_FILE_ACCEPT,
  VIDEO_FILE_ACCEPT,
} from "@/types/attachments";

export interface AttachMenuProps {
  disabled?: boolean;
  modelSupportsImage?: boolean;
  attachmentCount?: number;
  maxAttachments?: number;
  onFilesSelected?: (files: File[]) => void;
  onVideoSelected?: (file: File) => void;
  className?: string;
}

interface AttachItemDef {
  id: "image" | "document" | "video";
  label: string;
  icon: React.ReactNode;
}

const ATTACH_ITEMS: ReadonlyArray<AttachItemDef> = [
  {
    id: "image",
    label: STRINGS.attachMenu.image,
    icon: (
      <ImageIcon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
    ),
  },
  {
    id: "document",
    label: STRINGS.attachMenu.document,
    icon: (
      <FileText className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
    ),
  },
  {
    id: "video",
    label: STRINGS.attachMenu.video,
    icon: (
      <Video className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
    ),
  },
];

export function AttachMenu({
  disabled = false,
  modelSupportsImage = false,
  attachmentCount = 0,
  maxAttachments = ATTACHMENT_LIMITS.maxPerMessage,
  onFilesSelected,
  onVideoSelected,
  className,
}: AttachMenuProps) {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  const docInputRef = React.useRef<HTMLInputElement | null>(null);
  const videoInputRef = React.useRef<HTMLInputElement | null>(null);

  const atLimit = attachmentCount >= maxAttachments;

  const getItemState = (
    id: AttachItemDef["id"]
  ): { isDisabled: boolean; tooltip: string | null } => {
    if (atLimit) {
      return {
        isDisabled: true,
        tooltip: STRINGS.attachMenu.limitReachedTooltip(maxAttachments),
      };
    }

    if (id === "video") {
      if (!modelSupportsImage) {
        return {
          isDisabled: true,
          tooltip: STRINGS.attachMenu.textOnlyTooltip,
        };
      }
      if (!onVideoSelected) {
        return {
          isDisabled: true,
          tooltip: STRINGS.attachMenu.comingSoonTooltip,
        };
      }
      return { isDisabled: false, tooltip: null };
    }

    if (id === "image" && !modelSupportsImage) {
      return {
        isDisabled: true,
        tooltip: STRINGS.attachMenu.textOnlyTooltip,
      };
    }

    if (!onFilesSelected) {
      return {
        isDisabled: true,
        tooltip: STRINGS.attachMenu.comingSoonTooltip,
      };
    }

    return { isDisabled: false, tooltip: null };
  };

  const handleFileInputChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = event.target.files;
    if (fileList && fileList.length > 0 && onFilesSelected) {
      onFilesSelected(Array.from(fileList));
    }
    event.target.value = "";
  };

  const handleVideoInputChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    if (file && onVideoSelected) {
      onVideoSelected(file);
    }
    event.target.value = "";
  };

  const handleItemClick = (item: AttachItemDef, isDisabled: boolean) => {
    if (isDisabled) {
      return;
    }
    setOpen(false);
    if (item.id === "image") {
      imageInputRef.current?.click();
    } else if (item.id === "document") {
      docInputRef.current?.click();
    } else if (item.id === "video") {
      videoInputRef.current?.click();
    }
  };

  const handleItemKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (index + 1) % ATTACH_ITEMS.length;
      itemRefs.current[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = (index - 1 + ATTACH_ITEMS.length) % ATTACH_ITEMS.length;
      itemRefs.current[prev]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      itemRefs.current[ATTACH_ITEMS.length - 1]?.focus();
    }
  };

  return (
    <RadixTooltip.Provider delayDuration={200}>
      <input
        ref={imageInputRef}
        type="file"
        accept={IMAGE_FILE_ACCEPT}
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={docInputRef}
        type="file"
        accept={DOCUMENT_FILE_ACCEPT}
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept={VIDEO_FILE_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        onChange={handleVideoInputChange}
      />

      <RadixPopover.Root open={open} onOpenChange={setOpen}>
        <RadixPopover.Trigger asChild>
          <button
            ref={triggerRef}
            type="button"
            disabled={disabled}
            aria-label={STRINGS.attachMenu.triggerAria}
            aria-expanded={open}
            aria-haspopup="menu"
            className={cn(
              "inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-text transition-colors duration-150 ease-out",
              "hover:bg-secondary active:bg-border",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              "disabled:cursor-not-allowed disabled:opacity-40",
              open && "bg-secondary",
              className
            )}
          >
            <Plus className="size-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </RadixPopover.Trigger>

        <RadixPopover.Portal>
          <RadixPopover.Content
            align="start"
            side="top"
            sideOffset={8}
            collisionPadding={16}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              triggerRef.current?.focus();
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              itemRefs.current[0]?.focus();
            }}
            className={cn(
              "attach-popover z-popover flex flex-col gap-1 rounded-lg border border-border bg-surface p-1 text-text",
              "data-[state=open]:motion-safe:animate-popover-in"
            )}
          >
            <div
              role="menu"
              aria-label={STRINGS.attachMenu.menuLabel}
              className="flex flex-col"
            >
              {ATTACH_ITEMS.map((item, index) => {
                const { isDisabled, tooltip } = getItemState(item.id);
                const buttonEl = (
                  <button
                    ref={(node) => {
                      itemRefs.current[index] = node;
                    }}
                    type="button"
                    role="menuitem"
                    aria-disabled={isDisabled || undefined}
                    onClick={(event) => {
                      if (isDisabled) {
                        event.preventDefault();
                        return;
                      }
                      handleItemClick(item, false);
                    }}
                    onKeyDown={(event) => handleItemKeyDown(event, index)}
                    className={cn(
                      "flex h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm text-text transition-colors duration-150 ease-out",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      isDisabled
                        ? "cursor-not-allowed opacity-40"
                        : "cursor-pointer hover:bg-secondary active:bg-border"
                    )}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                );

                if (!tooltip) {
                  return <React.Fragment key={item.id}>{buttonEl}</React.Fragment>;
                }

                return (
                  <RadixTooltip.Root key={item.id}>
                    <RadixTooltip.Trigger asChild>{buttonEl}</RadixTooltip.Trigger>
                    <RadixTooltip.Portal>
                      <RadixTooltip.Content
                        side="right"
                        sideOffset={8}
                        collisionPadding={16}
                        className="z-toast rounded-md border border-border bg-surface px-3 py-2 text-xs text-text"
                      >
                        {tooltip}
                      </RadixTooltip.Content>
                    </RadixTooltip.Portal>
                  </RadixTooltip.Root>
                );
              })}
            </div>
          </RadixPopover.Content>
        </RadixPopover.Portal>
      </RadixPopover.Root>
    </RadixTooltip.Provider>
  );
}
