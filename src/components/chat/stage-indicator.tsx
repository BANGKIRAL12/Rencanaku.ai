"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { PROJECT_STAGES, type ProjectStage } from "@/types/project";

export interface StageIndicatorProps {
  currentStage: ProjectStage;
  onSelectStage?: (stage: ProjectStage) => void;
  className?: string;
}

export function StageIndicator({
  currentStage,
  onSelectStage,
  className,
}: StageIndicatorProps) {
  const activeStageIndex = Math.max(0, PROJECT_STAGES.indexOf(currentStage));

  return (
    <div
      className={cn(
        "flex h-11 shrink-0 items-center overflow-x-auto border-b border-border bg-background px-4 sm:px-6 lg:px-8",
        className
      )}
    >
      <ol
        aria-label={STRINGS.project.stageNavLabel}
        className="flex min-w-0 items-center gap-2 lg:gap-3"
      >
        {PROJECT_STAGES.map((stage, index) => {
          const label = STRINGS.project.stages[stage];
          const isCompleted = index < activeStageIndex;
          const isActive = index === activeStageIndex;
          const isLocked = index > activeStageIndex;

          const ariaLabel = isCompleted
            ? STRINGS.project.stageCompletedAria(label)
            : isActive
              ? STRINGS.project.stageActiveAria(label)
              : STRINGS.project.stageLockedAria(label);

          const circleClassName = cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums",
            isCompleted
              ? "bg-primary text-primary-foreground"
              : isActive
                ? "border-2 border-primary text-text"
                : "border border-border-strong text-text-muted"
          );

          const labelClassName = cn(
            "text-xs font-medium whitespace-nowrap",
            isActive
              ? "text-text"
              : isCompleted
                ? "hidden text-text lg:inline"
                : "hidden text-text-muted lg:inline"
          );

          const stepContent = (
            <>
              <span className={circleClassName} aria-hidden="true">
                {isCompleted ? (
                  <Check className="size-3" strokeWidth={2} />
                ) : (
                  index + 1
                )}
              </span>
              <span className={labelClassName}>{label}</span>
            </>
          );

          return (
            <li
              key={stage}
              aria-current={isActive ? "step" : undefined}
              data-locked={isLocked || undefined}
              className="flex shrink-0 items-center gap-2"
            >
              {isCompleted && onSelectStage ? (
                <button
                  type="button"
                  onClick={() => onSelectStage(stage)}
                  aria-label={ariaLabel}
                  className={cn(
                    "flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1 transition-colors duration-150 ease-out",
                    "hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  )}
                >
                  {stepContent}
                </button>
              ) : (
                <span
                  aria-label={ariaLabel}
                  className="flex items-center gap-2 px-1"
                >
                  {stepContent}
                </span>
              )}

              {index < PROJECT_STAGES.length - 1 ? (
                <span
                  aria-hidden="true"
                  className="h-px w-3 shrink-0 bg-border lg:w-4"
                />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
