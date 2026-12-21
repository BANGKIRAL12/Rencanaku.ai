"use client";

import * as React from "react";
import { Lock } from "lucide-react";
import { Tabs as RadixTabs } from "radix-ui";
import { cn } from "@/lib/utils";

export const Tabs = RadixTabs.Root;

export const TabsList = React.forwardRef<
  React.ComponentRef<typeof RadixTabs.List>,
  React.ComponentPropsWithoutRef<typeof RadixTabs.List>
>(function TabsList({ className, ...props }, ref) {
  return (
    <RadixTabs.List
      ref={ref}
      className={cn(
        "flex items-center gap-4 overflow-x-auto border-b border-border",
        className
      )}
      {...props}
    />
  );
});

export interface TabsTriggerProps
  extends React.ComponentPropsWithoutRef<typeof RadixTabs.Trigger> {
  locked?: boolean;
  stale?: boolean;
  staleLabel?: string;
}

export const TabsTrigger = React.forwardRef<
  React.ComponentRef<typeof RadixTabs.Trigger>,
  TabsTriggerProps
>(function TabsTrigger(
  {
    className,
    locked = false,
    stale = false,
    staleLabel,
    disabled = false,
    children,
    ...props
  },
  ref
) {
  const isDisabled = disabled || locked;
  return (
    <RadixTabs.Trigger
      ref={ref}
      disabled={isDisabled}
      aria-disabled={isDisabled || undefined}
      className={cn(
        "inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 border-b-2 border-transparent text-label font-medium whitespace-nowrap text-text-muted",
        "transition-colors duration-150 ease-out",
        "hover:text-text",
        "data-[state=active]:border-primary data-[state=active]:text-text",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        "disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40",
        className
      )}
      {...props}
    >
      {locked ? (
        <Lock className="size-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
      ) : null}
      <span>{children}</span>
      {stale && !locked ? (
        <span
          className="h-2 w-2 shrink-0 rounded-full bg-warning"
          role="img"
          aria-label={staleLabel}
        />
      ) : null}
    </RadixTabs.Trigger>
  );
});

export const TabsContent = React.forwardRef<
  React.ComponentRef<typeof RadixTabs.Content>,
  React.ComponentPropsWithoutRef<typeof RadixTabs.Content>
>(function TabsContent({ className, ...props }, ref) {
  return (
    <RadixTabs.Content
      ref={ref}
      className={cn(
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        className
      )}
      {...props}
    />
  );
});
