"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { Checkbox as RadixCheckbox } from "radix-ui";
import { cn } from "@/lib/utils";

export interface CheckboxProps
  extends React.ComponentPropsWithoutRef<typeof RadixCheckbox.Root> {
  label?: React.ReactNode;
  description?: string;
  containerClassName?: string;
}

export const Checkbox = React.forwardRef<
  React.ComponentRef<typeof RadixCheckbox.Root>,
  CheckboxProps
>(function Checkbox(
  {
    className,
    containerClassName,
    label,
    description,
    id,
    disabled = false,
    ...props
  },
  ref
) {
  const generatedId = React.useId();
  const checkboxId = id ?? generatedId;

  const control = (
    <RadixCheckbox.Root
      ref={ref}
      id={checkboxId}
      disabled={disabled}
      className={cn(
        "size-control-box inline-flex shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface text-primary-foreground",
        "transition-colors duration-150 ease-out",
        "hover:border-primary",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className
      )}
      {...props}
    >
      <RadixCheckbox.Indicator className="flex items-center justify-center">
        <Check className="size-4" strokeWidth={2} aria-hidden="true" />
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );

  if (!label) {
    return control;
  }

  return (
    <label
      htmlFor={checkboxId}
      className={cn(
        "flex min-h-10 cursor-pointer items-center gap-3 select-none",
        disabled && "cursor-not-allowed opacity-40",
        containerClassName
      )}
    >
      {control}
      <span className="flex flex-col">
        <span className="text-sm font-medium text-text">{label}</span>
        {description ? (
          <span className="text-xs text-text-muted">{description}</span>
        ) : null}
      </span>
    </label>
  );
});
