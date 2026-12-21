"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CircleAlert,
  FolderOpen,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  Dialog as RadixDialog,
  DropdownMenu as RadixDropdownMenu,
} from "radix-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  ApiClientError,
  deleteProject,
  listProjects,
  updateProject,
} from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/format";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  PROJECT_TITLE_MAX_LENGTH,
  type ProjectSummary,
} from "@/types/project";

export interface ProjectListProps {
  open: boolean;
  onNavigate: () => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

export function ProjectList({ open, onNavigate }: ProjectListProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();

  const [projects, setProjects] = React.useState<ProjectSummary[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [hasLoaded, setHasLoaded] = React.useState(false);

  const [renameTarget, setRenameTarget] = React.useState<ProjectSummary | null>(
    null
  );
  const [renameValue, setRenameValue] = React.useState("");
  const [renameError, setRenameError] = React.useState<string | null>(null);
  const [renameSaving, setRenameSaving] = React.useState(false);

  const [deleteTarget, setDeleteTarget] = React.useState<ProjectSummary | null>(
    null
  );
  const [deleteLoading, setDeleteLoading] = React.useState(false);

  const activeProjectId = React.useMemo(() => {
    const match = pathname?.match(/^\/project\/([^/]+)/);
    if (!match) {
      return null;
    }
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }, [pathname]);

  const requestSeqRef = React.useRef(0);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchProjects = React.useCallback(async () => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    try {
      const data = await listProjects();
      if (!mountedRef.current || requestSeqRef.current !== seq) {
        return;
      }
      setProjects(data.projects);
      setErrorMessage(null);
      setHasLoaded(true);
    } catch (error) {
      if (!mountedRef.current || requestSeqRef.current !== seq) {
        return;
      }
      if (error instanceof ApiClientError && error.status === 401) {
        router.push("/login");
        return;
      }
      setErrorMessage(
        error instanceof ApiClientError
          ? error.message
          : STRINGS.sidebar.loadErrorDescription
      );
    } finally {
      if (mountedRef.current && requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, [router]);

  const retryLoadProjects = () => {
    setLoading(true);
    setErrorMessage(null);
    void fetchProjects();
  };

  React.useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;

    listProjects()
      .then((data) => {
        if (cancelled || !mountedRef.current || requestSeqRef.current !== seq) {
          return;
        }
        setProjects(data.projects);
        setErrorMessage(null);
        setHasLoaded(true);
      })
      .catch((error: unknown) => {
        if (cancelled || !mountedRef.current || requestSeqRef.current !== seq) {
          return;
        }
        if (error instanceof ApiClientError && error.status === 401) {
          router.push("/login");
          return;
        }
        setErrorMessage(
          error instanceof ApiClientError
            ? error.message
            : STRINGS.sidebar.loadErrorDescription
        );
      })
      .finally(() => {
        if (cancelled || !mountedRef.current || requestSeqRef.current !== seq) {
          return;
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, router]);

  const openRenameDialog = (project: ProjectSummary) => {
    setRenameTarget(project);
    setRenameValue(project.title);
    setRenameError(null);
  };

  const handleRenameSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renameTarget) {
      return;
    }

    const trimmed = renameValue.trim();
    if (trimmed.length === 0) {
      setRenameError(STRINGS.sidebar.renameEmptyError);
      return;
    }
    if (trimmed.length > PROJECT_TITLE_MAX_LENGTH) {
      setRenameError(STRINGS.sidebar.renameTooLongError);
      return;
    }

    setRenameSaving(true);
    setRenameError(null);
    try {
      const { project: updated } = await updateProject(renameTarget.id, {
        title: trimmed,
      });

      setProjects((prev) =>
        [
          {
            id: updated.id,
            title: updated.title,
            stage: updated.stage,
            updated_at: updated.updated_at,
          },
          ...prev.filter((item) => item.id !== updated.id),
        ].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      );

      setRenameTarget(null);
      toast({
        title: STRINGS.sidebar.renameSuccess,
        variant: "success",
      });

      if (activeProjectId === updated.id) {
        router.refresh();
      }
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.fieldErrors?.title?.[0] ?? error.message
          : STRINGS.sidebar.renameError;
      setRenameError(message);
    } finally {
      setRenameSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) {
      return;
    }

    setDeleteLoading(true);
    const targetId = deleteTarget.id;
    try {
      await deleteProject(targetId);
      setProjects((prev) => prev.filter((item) => item.id !== targetId));
      setDeleteTarget(null);
      toast({
        title: STRINGS.sidebar.deleteSuccess,
        variant: "success",
      });

      if (activeProjectId === targetId) {
        onNavigate();
        router.push("/");
        router.refresh();
      }
    } catch (error) {
      toast({
        title: STRINGS.sidebar.deleteError,
        description:
          error instanceof ApiClientError ? error.message : undefined,
        variant: "error",
      });
    } finally {
      setDeleteLoading(false);
    }
  };

  if (loading && !hasLoaded) {
    return (
      <div
        aria-busy="true"
        aria-label={STRINGS.sidebar.loadingLabel}
        className="flex flex-col gap-2"
      >
        {SKELETON_ROWS.map((row) => (
          <div
            key={row}
            className="flex min-h-12 flex-col justify-center gap-2 rounded-md px-3 py-2"
          >
            <Skeleton className="h-4 w-3/4" />
            <div className="flex items-center gap-2">
              <Skeleton radius="full" className="h-6 w-16" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (errorMessage && !hasLoaded) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
        <CircleAlert
          className="size-8 text-danger"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold text-text">
            {STRINGS.sidebar.loadErrorTitle}
          </h2>
          <p className="text-sm text-text-muted">{errorMessage}</p>
        </div>
        <Button
          variant="secondary"
          size="md"
          onClick={retryLoadProjects}
        >
          {STRINGS.actions.retry}
        </Button>
      </div>
    );
  }

  if (projects.length === 0) {
    return (
      <EmptyState
        className="flex-1"
        icon={<FolderOpen className="size-8" strokeWidth={1.5} />}
        title={STRINGS.sidebar.emptyTitle}
        description={STRINGS.sidebar.emptyDescription}
      />
    );
  }

  return (
    <>
      <ul className="flex flex-col gap-1">
        {projects.map((project) => {
          const isActive = activeProjectId === project.id;
          const stageLabel = STRINGS.project.stages[project.stage];
          const relativeTime = formatRelativeTime(project.updated_at);

          return (
            <li
              key={project.id}
              className={cn(
                "group relative flex min-h-12 items-center rounded-md border-l-2 transition-colors duration-150 ease-out",
                isActive
                  ? "border-l-primary bg-secondary"
                  : "border-l-transparent hover:bg-secondary"
              )}
            >
              <Link
                href={`/project/${encodeURIComponent(project.id)}`}
                aria-current={isActive ? "page" : undefined}
                onClick={onNavigate}
                className="flex min-w-0 flex-1 flex-col gap-1 rounded-md py-2 pr-12 pl-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="truncate text-sm font-medium text-text">
                  {project.title}
                </span>
                <span className="flex min-w-0 items-center gap-2 text-xs text-text-muted">
                  <Badge variant="default">{stageLabel}</Badge>
                  {relativeTime ? (
                    <span className="truncate tabular-nums">
                      {relativeTime}
                    </span>
                  ) : null}
                </span>
              </Link>

              <RadixDropdownMenu.Root>
                <RadixDropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    aria-label={STRINGS.sidebar.projectMenuLabel(project.title)}
                    className={cn(
                      "absolute right-2 flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 ease-out",
                      "hover:bg-border hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                      "opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                    )}
                  >
                    <MoreHorizontal
                      className="size-4"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </button>
                </RadixDropdownMenu.Trigger>

                <RadixDropdownMenu.Portal>
                  <RadixDropdownMenu.Content
                    align="end"
                    sideOffset={4}
                    className={cn(
                      "z-popover min-w-40 rounded-lg border border-border bg-surface p-1 text-text",
                      "data-[state=open]:motion-safe:animate-popover-in"
                    )}
                  >
                    <RadixDropdownMenu.Item
                      onSelect={() => openRenameDialog(project)}
                      className="flex h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm text-text outline-none transition-colors duration-150 ease-out hover:bg-secondary focus:bg-secondary"
                    >
                      <Pencil
                        className="size-4 shrink-0"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>{STRINGS.common.rename}</span>
                    </RadixDropdownMenu.Item>
                    <RadixDropdownMenu.Item
                      onSelect={() => setDeleteTarget(project)}
                      className="flex h-10 cursor-pointer items-center gap-2 rounded-md px-3 text-sm text-danger outline-none transition-colors duration-150 ease-out hover:bg-secondary focus:bg-secondary"
                    >
                      <Trash2
                        className="size-4 shrink-0"
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                      <span>{STRINGS.common.delete}</span>
                    </RadixDropdownMenu.Item>
                  </RadixDropdownMenu.Content>
                </RadixDropdownMenu.Portal>
              </RadixDropdownMenu.Root>
            </li>
          );
        })}
      </ul>

      <RadixDialog.Root
        open={renameTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !renameSaving) {
            setRenameTarget(null);
            setRenameError(null);
          }
        }}
      >
        <RadixDialog.Portal>
          <RadixDialog.Overlay
            className={cn(
              "fixed inset-0 z-dialog bg-overlay",
              "data-[state=open]:motion-safe:animate-scrim-in data-[state=closed]:motion-safe:animate-scrim-out"
            )}
          />
          <RadixDialog.Content
            className={cn(
              "fixed top-1/2 left-1/2 z-dialog w-full max-w-dialog -translate-x-1/2 -translate-y-1/2",
              "px-4 sm:px-0 focus-visible:outline-none"
            )}
          >
            <form
              onSubmit={(event) => {
                void handleRenameSubmit(event);
              }}
              className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-6"
            >
              <div className="flex flex-col gap-2">
                <RadixDialog.Title className="text-xl font-semibold text-text">
                  {STRINGS.sidebar.renameDialogTitle}
                </RadixDialog.Title>
                <RadixDialog.Description className="text-sm text-text-muted">
                  {STRINGS.sidebar.renameDialogDescription}
                </RadixDialog.Description>
              </div>

              <Input
                label={STRINGS.sidebar.renameInputLabel}
                placeholder={STRINGS.sidebar.renameInputPlaceholder}
                value={renameValue}
                onChange={(event) => {
                  setRenameValue(event.target.value);
                  if (renameError) {
                    setRenameError(null);
                  }
                }}
                error={renameError ?? undefined}
                maxLength={PROJECT_TITLE_MAX_LENGTH}
                autoFocus
                disabled={renameSaving}
              />

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <RadixDialog.Close asChild>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={renameSaving}
                  >
                    {STRINGS.common.cancel}
                  </Button>
                </RadixDialog.Close>
                <Button
                  type="submit"
                  variant="primary"
                  loading={renameSaving}
                >
                  {STRINGS.common.save}
                </Button>
              </div>
            </form>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deleteLoading) {
            setDeleteTarget(null);
          }
        }}
        title={STRINGS.sidebar.deleteDialogTitle}
        description={STRINGS.sidebar.deleteDialogDescription(
          deleteTarget?.title ?? ""
        )}
        confirmLabel={STRINGS.common.delete}
        cancelLabel={STRINGS.common.cancel}
        variant="danger"
        loading={deleteLoading}
        onConfirm={handleDeleteConfirm}
      />
    </>
  );
}
