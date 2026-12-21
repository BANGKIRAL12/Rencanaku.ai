import * as React from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export type BannerVariant = "info" | "success" | "warning" | "danger";

export interface BannerProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: BannerVariant;
  action?: React.ReactNode;
}

const VARIANT_STYLES: Record<BannerVariant, string> = {
  info: "bg-secondary border-l-border-strong",
  success: "bg-accent-subtle border-l-accent",
  warning: "bg-warning-subtle border-l-warning",
  danger: "bg-danger-subtle border-l-danger",
};

const VARIANT_ICONS: Record<BannerVariant, React.ReactNode> = {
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
  danger: (
    <CircleAlert
      className="size-4 shrink-0 text-danger"
      strokeWidth={1.5}
      aria-hidden="true"
    />
  ),
};

export function Banner({
  className,
  variant = "info",
  action,
  children,
  ...props
}: BannerProps) {
  const isAlert = variant === "danger";
  return (
    <div
      role={isAlert ? "alert" : "status"}
      className={cn(
        "border-l-banner flex flex-col gap-3 rounded-md px-4 py-3 text-sm text-text sm:flex-row sm:items-center sm:justify-between",
        VARIANT_STYLES[variant],
        className
      )}
      {...props}
    >
      <div className="flex min-w-0 items-start gap-2 sm:items-center">
        <span className="mt-1 flex shrink-0 items-center sm:mt-0">
          {VARIANT_ICONS[variant]}
        </span>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}
