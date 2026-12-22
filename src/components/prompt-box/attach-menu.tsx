"use client";

import * as React from "react";
import { FileText, Image as ImageIcon, Plus, Video } from "lucide-react";
import { Popover as RadixPopover, Tooltip as RadixTooltip } from "radix-ui";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";

export interface AttachMenuProps {
  disabled?: boolean;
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
    icon: <ImageIcon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />,
  },
  {
    id: "document",
    label: STRINGS.attachMenu.document,
    icon: <FileText className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />,
  },
  {
    id: "video",
    label: STRINGS.attachMenu.video,
    icon: <Video className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />,
  },
];

export function AttachMenu({ disabled = false, className }: AttachMenuProps) {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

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
              {ATTACH_ITEMS.map((item, index) => (
                <RadixTooltip.Root key={item.id}>
                  <RadixTooltip.Trigger asChild>
                    <button
                      ref={(node) => {
                        itemRefs.current[index] = node;
                      }}
                      type="button"
                      role="menuitem"
                      aria-disabled="true"
                      onClick={(event) => {
                        event.preventDefault();
                      }}
                      onKeyDown={(event) => handleItemKeyDown(event, index)}
                      className="flex h-10 w-full cursor-not-allowed items-center gap-3 rounded-md px-3 text-left text-sm text-text opacity-40 transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </button>
                  </RadixTooltip.Trigger>
                  <RadixTooltip.Portal>
                    <RadixTooltip.Content
                      side="right"
                      sideOffset={8}
                      collisionPadding={16}
                      className="z-toast rounded-md border border-border bg-surface px-3 py-2 text-xs text-text"
                    >
                      {STRINGS.attachMenu.comingSoonTooltip}
                    </RadixTooltip.Content>
                  </RadixTooltip.Portal>
                </RadixTooltip.Root>
              ))}
            </div>
          </RadixPopover.Content>
        </RadixPopover.Portal>
      </RadixPopover.Root>
    </RadixTooltip.Provider>
  );
}
