"use client";

import * as React from "react";
import { AlertDialog as RadixAlertDialog } from "radix-ui";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "danger";
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  trigger?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = STRINGS.common.confirm,
  cancelLabel = STRINGS.common.cancel,
  variant = "primary",
  loading = false,
  onConfirm,
  trigger,
}: ConfirmDialogProps) {
  return (
    <RadixAlertDialog.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? (
        <RadixAlertDialog.Trigger asChild>{trigger}</RadixAlertDialog.Trigger>
      ) : null}
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay
          className={cn(
            "fixed inset-0 z-dialog bg-overlay",
            "data-[state=open]:motion-safe:animate-scrim-in data-[state=closed]:motion-safe:animate-scrim-out"
          )}
        />
        <RadixAlertDialog.Content
          className={cn(
            "fixed top-1/2 left-1/2 z-dialog w-full max-w-dialog -translate-x-1/2 -translate-y-1/2",
            "px-4 sm:px-0 focus-visible:outline-none"
          )}
        >
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6">
            <div className="flex flex-col gap-2">
              <RadixAlertDialog.Title className="text-xl font-semibold text-text">
                {title}
              </RadixAlertDialog.Title>
              <RadixAlertDialog.Description className="text-sm text-text-muted">
                {description}
              </RadixAlertDialog.Description>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <RadixAlertDialog.Cancel asChild>
                <Button variant="secondary" disabled={loading}>
                  {cancelLabel}
                </Button>
              </RadixAlertDialog.Cancel>
              <RadixAlertDialog.Action asChild>
                <Button
                  variant={variant === "danger" ? "danger" : "primary"}
                  loading={loading}
                  onClick={(event) => {
                    event.preventDefault();
                    void onConfirm();
                  }}
                >
                  {confirmLabel}
                </Button>
              </RadixAlertDialog.Action>
            </div>
          </div>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  );
}
