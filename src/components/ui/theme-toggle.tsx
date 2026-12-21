"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { STRINGS } from "@/lib/strings";
import { Button } from "./button";
import { useTheme } from "./theme-provider";

export interface ThemeToggleProps {
  className?: string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  const label = isDark
    ? STRINGS.theme.switchToLight
    : STRINGS.theme.switchToDark;

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggleTheme}
      aria-label={label}
      className={className}
    >
      {isDark ? (
        <Sun className="size-5" strokeWidth={1.5} aria-hidden="true" />
      ) : (
        <Moon className="size-5" strokeWidth={1.5} aria-hidden="true" />
      )}
    </Button>
  );
}
