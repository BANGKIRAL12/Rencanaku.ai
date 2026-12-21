"use client";

import * as React from "react";
import { Switch as RadixSwitch } from "radix-ui";
import { cn } from "@/lib/utils";

export interface SwitchProps
  extends React.ComponentPropsWithoutRef<typeof RadixSwitch.Root> {
  label?: React.ReactNode;
  description?: string;
  containerClassName?: string;
}

export const Switch = React.forwardRef<
  React.ComponentRef<typeof RadixSwitch.Root>,
  SwitchProps
>(function Switch(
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
  const switchId = id ?? generatedId;
  const descriptionId = description ? `${switchId}-desc` : undefined;

  const control = (
    <RadixSwitch.Root
      ref={ref}
      id={switchId}
      disabled={disabled}
      aria-describedby={props["aria-describedby"] ?? descriptionId}
      className={cn(
        "inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-border-strong bg-secondary",
        "transition-colors duration-150 ease-out",
        "hover:border-primary",
        "data-[state=checked]:border-primary data-[state=checked]:bg-primary",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className
      )}
      {...props}
    >
      <RadixSwitch.Thumb
        className={cn(
          "pointer-events-none block size-4 translate-x-1 rounded-full bg-text-muted",
          "transition-transform duration-150 ease-out",
          "data-[state=checked]:translate-x-6 data-[state=checked]:bg-primary-foreground"
        )}
      />
    </RadixSwitch.Root>
  );

  if (!label) {
    return control;
  }

  return (
    <div
      className={cn(
        "flex min-h-10 items-center justify-between gap-4",
        disabled && "opacity-40",
        containerClassName
      )}
    >
      <label
        htmlFor={switchId}
        className={cn(
          "flex min-w-0 flex-1 flex-col cursor-pointer select-none",
          disabled && "cursor-not-allowed"
        )}
      >
        <span className="text-sm font-medium text-text">{label}</span>
        {description ? (
          <span id={descriptionId} className="text-xs text-text-muted">
            {description}
          </span>
        ) : null}
      </label>
      {control}
    </div>
  );
});
