import * as React from "react";
import { cn } from "@/lib/utils";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  radius?: "sm" | "md" | "lg" | "xl" | "full";
}

const RADIUS_CLASSES: Record<NonNullable<SkeletonProps["radius"]>, string> = {
  sm: "rounded-sm",
  md: "rounded-md",
  lg: "rounded-lg",
  xl: "rounded-xl",
  full: "rounded-full",
};

export function Skeleton({
  className,
  radius = "md",
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "bg-secondary motion-safe:animate-skeleton",
        RADIUS_CLASSES[radius],
        className
      )}
      {...props}
    />
  );
}
