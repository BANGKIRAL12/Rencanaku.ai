"use client";

import * as React from "react";
import { Mic } from "lucide-react";
import { Tooltip as RadixTooltip } from "radix-ui";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";

export interface MicButtonProps {
  className?: string;
}

export function MicButton({ className }: MicButtonProps) {
  return (
    <RadixTooltip.Provider delayDuration={200}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>
          <button
            type="button"
            aria-disabled="true"
            aria-label={STRINGS.promptBox.micAria}
            onClick={(event) => {
              event.preventDefault();
            }}
            className={cn(
              "inline-flex h-10 w-10 shrink-0 cursor-not-allowed items-center justify-center rounded-md text-text opacity-40 transition-colors duration-150 ease-out",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              className
            )}
          >
            <Mic className="size-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side="top"
            sideOffset={8}
            collisionPadding={16}
            className="z-toast rounded-md border border-border bg-surface px-3 py-2 text-xs text-text"
          >
            {STRINGS.promptBox.micDisabledTooltip}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}
