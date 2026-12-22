"use client";

import * as React from "react";
import { Check, Pencil, X } from "lucide-react";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, updateProject } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { PROJECT_TITLE_MAX_LENGTH } from "@/types/project";

export interface EditableProjectTitleProps {
  projectId: string;
  title: string;
  onTitleChange: (nextTitle: string) => void;
  onUnauthorized?: () => void;
}

export function EditableProjectTitle({
  projectId,
  title,
  onTitleChange,
  onUnauthorized,
}: EditableProjectTitleProps) {
  const { toast } = useToast();
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(title);
  const [saving, setSaving] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const cancelRef = React.useRef(false);

  React.useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const startEditing = () => {
    cancelRef.current = false;
    setDraft(title);
    setEditing(true);
  };

  const cancelEditing = () => {
    cancelRef.current = true;
    setDraft(title);
    setEditing(false);
  };

  const commitSave = async () => {
    if (cancelRef.current || saving) {
      cancelRef.current = false;
      return;
    }

    const trimmed = draft.trim();
    if (!trimmed) {
      toast({
        title: STRINGS.project.renameEmptyError,
        variant: "warning",
      });
      setDraft(title);
      setEditing(false);
      return;
    }

    if (trimmed === title) {
      setEditing(false);
      return;
    }

    setSaving(true);
    try {
      const { project } = await updateProject(projectId, { title: trimmed });
      onTitleChange(project.title);
      setEditing(false);
      toast({
        title: STRINGS.sidebar.renameSuccess,
        variant: "success",
      });
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthorized?.();
        return;
      }
      toast({
        title: STRINGS.project.renameError,
        description:
          error instanceof ApiClientError
            ? error.fieldErrors?.title?.[0] ?? error.message
            : undefined,
        variant: "error",
      });
      setDraft(title);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void commitSave();
        }}
        className="flex min-w-0 max-w-full flex-1 items-center gap-1"
      >
        <label htmlFor="workspace-project-title-input" className="sr-only">
          {STRINGS.sidebar.renameInputLabel}
        </label>
        <input
          ref={inputRef}
          id="workspace-project-title-input"
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            void commitSave();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              cancelEditing();
            }
          }}
          placeholder={STRINGS.project.renamePlaceholder}
          maxLength={PROJECT_TITLE_MAX_LENGTH}
          disabled={saving}
          className={cn(
            "h-8 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-2 text-sm font-medium text-text",
            "placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            "disabled:opacity-60 sm:max-w-xs"
          )}
        />
        <button
          type="submit"
          disabled={saving}
          aria-label={STRINGS.project.renameSaveAria}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text transition-colors duration-150 ease-out hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <Check className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
        <button
          type="button"
          onMouseDown={() => {
            cancelRef.current = true;
          }}
          onClick={cancelEditing}
          aria-label={STRINGS.common.cancel}
          className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 ease-out hover:bg-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
        </button>
      </form>
    );
  }

  return (
    <button
      type="button"
      onClick={startEditing}
      aria-label={`${STRINGS.project.renameAria}: ${title}`}
      className={cn(
        "group inline-flex h-10 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors duration-150 ease-out",
        "hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      )}
    >
      <span className="truncate text-sm font-medium text-text">{title}</span>
      <Pencil
        className="size-4 shrink-0 text-text-muted opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100"
        strokeWidth={1.5}
        aria-hidden="true"
      />
    </button>
  );
}
