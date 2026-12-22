"use client";

import * as React from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

export interface AppHeaderProps {
  sidebarOpen: boolean;
  sidebarId: string;
  onOpenSidebar: () => void;
  menuButtonRef?: React.RefObject<HTMLButtonElement | null>;
  projectTitle?: string;
  titleSlot?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function AppHeader({
  sidebarOpen,
  sidebarId,
  onOpenSidebar,
  menuButtonRef,
  projectTitle,
  titleSlot,
  actions,
  className,
}: AppHeaderProps) {
  return (
    <header
      className={cn(
        "pt-safe sticky top-0 z-10 flex h-14 w-full shrink-0 items-center justify-between gap-4 border-b border-border bg-background px-4 sm:px-6 lg:px-8",
        className
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
        <Logo className="shrink-0" />
        {titleSlot ? (
          <div className="flex min-w-0 flex-1 items-center">{titleSlot}</div>
        ) : projectTitle ? (
          <span className="truncate text-sm font-medium text-text">
            {projectTitle}
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {actions}
        <Button
          ref={menuButtonRef}
          variant="ghost"
          size="icon"
          onClick={onOpenSidebar}
          aria-expanded={sidebarOpen}
          aria-controls={sidebarId}
          aria-label={STRINGS.header.openSidebar}
        >
          <Menu className="size-5" strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
