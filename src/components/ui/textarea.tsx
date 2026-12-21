import * as React from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

export interface TextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea(
    {
      className,
      containerClassName,
      label,
      hint,
      error,
      id,
      disabled = false,
      rows = 3,
      "aria-describedby": ariaDescribedBy,
      ...props
    },
    ref
  ) {
    const generatedId = React.useId();
    const textareaId = id ?? generatedId;
    const hintId = hint ? `${textareaId}-hint` : undefined;
    const errorId = error ? `${textareaId}-error` : undefined;
    const describedBy =
      [ariaDescribedBy, errorId, hintId].filter(Boolean).join(" ") || undefined;

    return (
      <div className={cn("flex w-full flex-col gap-1", containerClassName)}>
        {label ? (
          <label
            htmlFor={textareaId}
            className="text-label font-medium text-text"
          >
            {label}
          </label>
        ) : null}
        <textarea
          ref={ref}
          id={textareaId}
          rows={rows}
          disabled={disabled}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy}
          className={cn(
            "min-h-20 w-full rounded-md border bg-surface px-3 py-2 text-sm text-text placeholder:text-text-muted",
            "transition-colors duration-150 ease-out",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            "disabled:cursor-not-allowed disabled:bg-secondary disabled:opacity-40",
            error ? "border-danger" : "border-border-strong",
            className
          )}
          {...props}
        />
        {error ? (
          <p
            id={errorId}
            role="alert"
            className="flex items-center gap-1 text-xs font-medium text-danger"
          >
            <CircleAlert
              className="size-4 shrink-0"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{error}</span>
          </p>
        ) : hint ? (
          <p id={hintId} className="text-xs text-text-muted">
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);
