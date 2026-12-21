"use client";

import * as React from "react";
import { RadioGroup as RadixRadioGroup } from "radix-ui";
import { cn } from "@/lib/utils";

export const RadioGroup = React.forwardRef<
  React.ComponentRef<typeof RadixRadioGroup.Root>,
  React.ComponentPropsWithoutRef<typeof RadixRadioGroup.Root>
>(function RadioGroup({ className, ...props }, ref) {
  return (
    <RadixRadioGroup.Root
      ref={ref}
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
});

export interface RadioGroupItemProps
  extends React.ComponentPropsWithoutRef<typeof RadixRadioGroup.Item> {
  label?: React.ReactNode;
  description?: string;
  containerClassName?: string;
}

export const RadioGroupItem = React.forwardRef<
  React.ComponentRef<typeof RadixRadioGroup.Item>,
  RadioGroupItemProps
>(function RadioGroupItem(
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
  const radioId = id ?? generatedId;

  const control = (
    <RadixRadioGroup.Item
      ref={ref}
      id={radioId}
      disabled={disabled}
      className={cn(
        "size-control-box inline-flex shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface",
        "transition-colors duration-150 ease-out",
        "hover:border-primary",
        "data-[state=checked]:border-primary",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className
      )}
      {...props}
    >
      <RadixRadioGroup.Indicator className="flex items-center justify-center">
        <span className="h-2 w-2 rounded-full bg-primary" aria-hidden="true" />
      </RadixRadioGroup.Indicator>
    </RadixRadioGroup.Item>
  );

  if (!label) {
    return control;
  }

  return (
    <label
      htmlFor={radioId}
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
