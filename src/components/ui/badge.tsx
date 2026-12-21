import * as React from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "default"
  | "mvp"
  | "advanced"
  | "waiting"
  | "inProgress"
  | "done"
  | "warning"
  | "danger";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  icon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: "bg-secondary text-text border-border-strong",
  mvp: "bg-accent-subtle text-text border-accent",
  advanced: "bg-secondary text-text border-border-strong",
  waiting: "bg-secondary text-text border-border-strong",
  inProgress: "bg-warning-subtle text-text border-warning",
  done: "bg-accent-subtle text-text border-accent",
  warning: "bg-warning-subtle text-text border-warning",
  danger: "bg-danger-subtle text-text border-danger",
};

export function Badge({
  className,
  variant = "default",
  icon,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs font-medium whitespace-nowrap tabular-nums",
        VARIANT_CLASSES[variant],
        className
      )}
      {...props}
    >
      {icon ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <span>{children}</span>
    </span>
  );
}
