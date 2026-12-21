"use client";

import * as React from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { Toast as RadixToast } from "radix-ui";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";

export type ToastVariant = "info" | "success" | "warning" | "error";

export interface ToastInput {
  title: string;
  description?: string;
  variant?: ToastVariant;
  duration?: number;
}

interface ToastItem extends ToastInput {
  id: string;
  variant: ToastVariant;
  duration: number;
  open: boolean;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

const VARIANT_ICONS: Record<ToastVariant, React.ReactNode> = {
  info: (
    <Info
      className="size-4 shrink-0 text-text-muted"
      strokeWidth={1.5}
      aria-hidden="true"
    />
  ),
  success: (
    <CircleCheck
      className="size-4 shrink-0 text-accent"
      strokeWidth={1.5}
      aria-hidden="true"
    />
  ),
  warning: (
    <TriangleAlert
      className="size-4 shrink-0 text-warning"
      strokeWidth={1.5}
      aria-hidden="true"
    />
  ),
  error: (
    <CircleAlert
      className="size-4 shrink-0 text-danger"
      strokeWidth={1.5}
      aria-hidden="true"
    />
  ),
};

const DEFAULT_DURATION_MS = 5000;
const ERROR_DURATION_MS = 8000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([]);
  const counterRef = React.useRef(0);

  const dismiss = React.useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = React.useCallback((input: ToastInput) => {
    counterRef.current += 1;
    const id = `toast-${counterRef.current}`;
    const variant: ToastVariant = input.variant ?? "info";
    const duration =
      input.duration ??
      (variant === "error" ? ERROR_DURATION_MS : DEFAULT_DURATION_MS);

    setItems((prev) => [
      ...prev,
      {
        ...input,
        id,
        variant,
        duration,
        open: true,
      },
    ]);
  }, []);

  const contextValue = React.useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={contextValue}>
      <RadixToast.Provider label={STRINGS.toast.regionLabel}>
        {children}
        {items.map((item) => {
          const isError = item.variant === "error";
          return (
            <RadixToast.Root
              key={item.id}
              open={item.open}
              duration={item.duration}
              type={isError ? "foreground" : "background"}
              role={isError ? "alert" : "status"}
              aria-live={isError ? "assertive" : "polite"}
              onOpenChange={(open) => {
                if (!open) {
                  dismiss(item.id);
                }
              }}
              className={cn(
                "flex w-full max-w-toast items-start gap-3 rounded-md border border-border bg-surface p-3 text-text",
                "motion-safe:animate-toast-in",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              )}
            >
              <span className="mt-1 flex shrink-0 items-center">
                {VARIANT_ICONS[item.variant]}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <RadixToast.Title className="text-sm font-medium text-text">
                  {item.title}
                </RadixToast.Title>
                {item.description ? (
                  <RadixToast.Description className="text-xs text-text-muted">
                    {item.description}
                  </RadixToast.Description>
                ) : null}
              </div>
              <RadixToast.Close
                aria-label={STRINGS.toast.dismiss}
                className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 ease-out hover:bg-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
              </RadixToast.Close>
            </RadixToast.Root>
          );
        })}
        <RadixToast.Viewport className="pb-safe fixed right-0 bottom-0 left-0 z-toast flex flex-col items-center gap-2 p-4 outline-none sm:left-auto sm:items-end" />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast harus digunakan di dalam ToastProvider.");
  }
  return ctx;
}
