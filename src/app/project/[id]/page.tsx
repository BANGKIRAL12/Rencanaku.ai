import { notFound } from "next/navigation";
import { Check, FileText, Package } from "lucide-react";
import { AppShell } from "@/components/sidebar/app-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { STRINGS } from "@/lib/strings";
import { getDb } from "@/server/db/client";
import { getProjectById } from "@/server/db/projects";
import { PROJECT_STAGES } from "@/types/project";

export const dynamic = "force-dynamic";

interface ProjectPageProps {
  params: Promise<{ id: string }>;
}

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { id } = await params;
  const project = getProjectById(getDb(), id);

  if (!project) {
    notFound();
  }

  const activeStageIndex = Math.max(0, PROJECT_STAGES.indexOf(project.stage));

  return (
    <AppShell
      projectTitle={project.title}
      headerActions={
        <Button
          variant="secondary"
          size="sm"
          disabled
          aria-label={STRINGS.header.exportDisabledHint}
        >
          <Package
            className="size-4 shrink-0"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span className="hidden sm:inline">{STRINGS.actions.exportZip}</span>
        </Button>
      }
    >
      <div className="flex h-11 shrink-0 items-center overflow-x-auto border-b border-border bg-background px-4 sm:px-6 lg:px-8">
        <ol
          aria-label={STRINGS.project.stageNavLabel}
          className="flex items-center gap-3"
        >
          {PROJECT_STAGES.map((stage, index) => {
            const label = STRINGS.project.stages[stage];
            const isCompleted = index < activeStageIndex;
            const isActive = index === activeStageIndex;

            return (
              <li
                key={stage}
                aria-current={isActive ? "step" : undefined}
                className="flex shrink-0 items-center gap-2"
              >
                <span
                  className={
                    isCompleted
                      ? "flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground"
                      : isActive
                        ? "flex h-5 w-5 items-center justify-center rounded-full border-2 border-primary text-xs font-medium text-text tabular-nums"
                        : "flex h-5 w-5 items-center justify-center rounded-full border border-border-strong text-xs font-medium text-text-muted tabular-nums"
                  }
                >
                  {isCompleted ? (
                    <Check
                      className="size-3"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  ) : (
                    index + 1
                  )}
                </span>
                <span
                  className={
                    isActive
                      ? "text-xs font-medium whitespace-nowrap text-text"
                      : "hidden text-xs font-medium whitespace-nowrap text-text-muted lg:inline"
                  }
                >
                  {label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <main className="flex flex-1 flex-col items-center px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex w-full max-w-chat flex-1 flex-col items-center justify-center gap-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="text-2xl font-semibold tracking-tight text-text">
              {project.title}
            </h1>
            <Badge variant="default">
              {STRINGS.project.stages[project.stage]}
            </Badge>
          </div>
          <EmptyState
            icon={<FileText className="size-8" strokeWidth={1.5} />}
            title={STRINGS.project.workspaceEmptyTitle}
            description={STRINGS.project.workspaceEmptyDescription}
          />
        </div>
      </main>
    </AppShell>
  );
}
