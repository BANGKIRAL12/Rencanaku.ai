import * as React from "react";
import Link from "next/link";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";

export interface LogoProps {
  href?: string;
  className?: string;
}

export function Logo({ href = "/", className }: LogoProps) {
  const content = (
    <>
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-item bg-primary text-sm font-semibold text-primary-foreground"
      >
        {STRINGS.app.logoMark}
      </span>
      <span className="text-base font-semibold tracking-tight whitespace-nowrap text-text">
        {STRINGS.app.name}
      </span>
    </>
  );

  if (!href) {
    return <div className={cn("inline-flex items-center gap-2", className)}>{content}</div>;
  }

  return (
    <Link
      href={href}
      aria-label={STRINGS.app.homeAriaLabel}
      className={cn(
        "inline-flex items-center gap-2 rounded-md transition-opacity duration-150 ease-out hover:opacity-80",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        className
      )}
    >
      {content}
    </Link>
  );
}
