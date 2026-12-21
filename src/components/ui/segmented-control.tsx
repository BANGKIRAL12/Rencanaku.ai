"use client";

import * as React from "react";
import { RadioGroup as RadixRadioGroup } from "radix-ui";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: ReadonlyArray<SegmentedOption<T>>;
  "aria-label": string;
  disabled?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  "aria-label": ariaLabel,
  disabled = false,
  className,
}: SegmentedControlProps<T>) {
  return (
    <RadixRadioGroup.Root
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      aria-label={ariaLabel}
      disabled={disabled}
      orientation="horizontal"
      className={cn(
        "inline-flex items-center gap-1 rounded-md bg-secondary p-1",
        disabled && "opacity-40",
        className
      )}
    >
      {options.map((option) => (
        <RadixRadioGroup.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled || disabled}
          className={cn(
            "inline-flex h-8 cursor-pointer items-center justify-center rounded-item border border-transparent px-3 text-label font-medium text-text-muted",
            "transition-colors duration-150 ease-out",
            "hover:text-text",
            "data-[state=checked]:border-border data-[state=checked]:bg-surface data-[state=checked]:text-text",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            "disabled:cursor-not-allowed disabled:opacity-40"
          )}
        >
          {option.label}
        </RadixRadioGroup.Item>
      ))}
    </RadixRadioGroup.Root>
  );
}
