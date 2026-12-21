"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, Settings, X } from "lucide-react";
import { Dialog as RadixDialog, VisuallyHidden } from "radix-ui";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { ProjectList } from "./project-list";

export interface SidebarProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  id: string;
  triggerRef?: React.RefObject<HTMLButtonElement | null>;
  children?: React.ReactNode;
}

export function Sidebar({
  open,
  onOpenChange,
  id,
  triggerRef,
  children,
}: SidebarProps) {
  const skipFocusRestoreRef = React.useRef(false);

  const handleNavigate = React.useCallback(() => {
    skipFocusRestoreRef.current = true;
    onOpenChange(false);
  }, [onOpenChange]);

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cn(
            "fixed inset-0 z-40 bg-overlay",
            "data-[state=open]:motion-safe:animate-scrim-in data-[state=closed]:motion-safe:animate-scrim-out"
          )}
        />
        <RadixDialog.Content
          id={id}
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (skipFocusRestoreRef.current) {
              skipFocusRestoreRef.current = false;
              return;
            }
            if (triggerRef?.current) {
              event.preventDefault();
              triggerRef.current.focus();
            }
          }}
          className={cn(
            "w-sidebar fixed top-0 bottom-0 left-0 z-50 flex flex-col border-r border-border bg-surface text-text focus-visible:outline-none",
            "data-[state=open]:motion-safe:animate-sidebar-in data-[state=closed]:motion-safe:animate-sidebar-out"
          )}
        >
          <VisuallyHidden.Root>
            <RadixDialog.Title>{STRINGS.sidebar.dialogTitle}</RadixDialog.Title>
          </VisuallyHidden.Root>

          <nav
            aria-label={STRINGS.sidebar.navLabel}
            className="flex h-full flex-col"
          >
            <div className="pt-safe flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
              <Button
                variant="secondary"
                size="md"
                className="min-w-0 flex-1 justify-start"
                asChild
              >
                <Link href="/" onClick={handleNavigate}>
                  <Plus
                    className="size-4 shrink-0"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span className="truncate">{STRINGS.sidebar.newProject}</span>
                </Link>
              </Button>
              <RadixDialog.Close asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={STRINGS.header.closeSidebar}
                >
                  <X className="size-5" strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </RadixDialog.Close>
            </div>

            <div className="flex flex-1 flex-col overflow-y-auto p-3">
              {children ?? (
                <ProjectList open={open} onNavigate={handleNavigate} />
              )}
            </div>

            <div className="pb-safe flex items-center gap-2 border-t border-border p-3">
              <ThemeToggle />
              <Button
                variant="ghost"
                size="md"
                className="flex-1 justify-start"
                asChild
              >
                <Link
                  href="/settings"
                  onClick={() => {
                    skipFocusRestoreRef.current = true;
                    onOpenChange(false);
                  }}
                >
                  <Settings
                    className="size-4 shrink-0"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <span>{STRINGS.sidebar.settings}</span>
                </Link>
              </Button>
            </div>
          </nav>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
