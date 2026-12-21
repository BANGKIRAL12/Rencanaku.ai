import * as React from "react";
import { Loader } from "lucide-react";
import { Slot } from "radix-ui";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg" | "icon";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  asChild?: boolean;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground border border-transparent hover:opacity-90 active:opacity-80",
  secondary:
    "bg-secondary text-text border border-border-strong hover:bg-border active:opacity-90",
  ghost:
    "bg-transparent text-text border border-transparent hover:bg-secondary active:bg-border",
  danger:
    "bg-danger text-primary-foreground border border-transparent hover:opacity-90 active:opacity-80",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 gap-2 text-label",
  md: "h-10 px-4 gap-2 text-label",
  lg: "h-12 px-4 gap-2 text-label",
  icon: "h-10 w-10 p-0",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      className,
      variant = "primary",
      size = "md",
      loading = false,
      disabled = false,
      asChild = false,
      fullWidth = false,
      type = "button",
      children,
      ...props
    },
    ref
  ) {
    const isDisabled = disabled || loading;
    const baseClasses = cn(
      "inline-flex cursor-pointer items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors duration-150 ease-out",
      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
      "disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40",
      VARIANT_CLASSES[variant],
      SIZE_CLASSES[size],
      fullWidth ? "w-full min-w-0" : "shrink-0",
      className
    );

    if (asChild) {
      return (
        <Slot.Root
          ref={ref}
          className={baseClasses}
          aria-disabled={isDisabled || undefined}
          {...props}
        >
          {children}
        </Slot.Root>
      );
    }

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={baseClasses}
        {...props}
      >
        {loading ? (
          <>
            <Loader
              className="size-4 shrink-0 motion-safe:animate-spinner motion-reduce:hidden"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            {size === "icon" ? (
              <span className="sr-only">{STRINGS.common.loading}</span>
            ) : (
              <>
                <span className="hidden motion-reduce:inline">
                  {STRINGS.common.loading}
                </span>
                <span className="motion-reduce:hidden">{children}</span>
              </>
            )}
          </>
        ) : (
          children
        )}
      </button>
    );
  }
);
