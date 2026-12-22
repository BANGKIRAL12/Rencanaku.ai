"use client";

import * as React from "react";
import { Command } from "cmdk";
import {
  Check,
  ChevronDown,
  CircleAlert,
  Image as ImageIcon,
  Search,
  X,
} from "lucide-react";
import { Popover as RadixPopover } from "radix-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { filterModels } from "@/lib/model-filter";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import type { ModelRecord } from "@/types/models";

export interface ModelComboboxProps {
  models: ModelRecord[];
  value: string | null;
  onChange: (modelId: string) => void;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  disabled?: boolean;
  gatewayConfigured?: boolean;
  className?: string;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

export function ModelCombobox({
  models,
  value,
  onChange,
  loading = false,
  error = null,
  onRetry,
  disabled = false,
  gatewayConfigured = true,
  className,
}: ModelComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [activeValue, setActiveValue] = React.useState("");

  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const popoverId = React.useId();

  const selectedModel = React.useMemo(
    () => models.find((model) => model.id === value) ?? null,
    [models, value]
  );

  const filteredModels = React.useMemo(
    () => filterModels(models, search),
    [models, search]
  );

  const availableFiltered = React.useMemo(
    () => filteredModels.filter((model) => model.available),
    [filteredModels]
  );

  const effectiveActiveValue = React.useMemo(() => {
    if (
      activeValue &&
      availableFiltered.some((model) => model.id === activeValue)
    ) {
      return activeValue;
    }
    return availableFiltered[0]?.id ?? "";
  }, [activeValue, availableFiltered]);

  const isTriggerDisabled = disabled || !gatewayConfigured;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      setSearch("");
      const initialModel =
        (value && models.some((m) => m.id === value && m.available)
          ? value
          : models.find((m) => m.available)?.id) ?? "";
      setActiveValue(initialModel);
    }
  };

  const handleSearchChange = (nextSearch: string) => {
    setSearch(nextSearch);
    const matches = filterModels(models, nextSearch);
    const firstAvailable = matches.find((model) => model.available);
    setActiveValue(firstAvailable?.id ?? "");
  };

  const handleSelectModel = (modelId: string) => {
    const target = models.find((model) => model.id === modelId);
    if (!target || !target.available) {
      return;
    }
    onChange(target.id);
    setOpen(false);
    setSearch("");
  };

  const triggerLabel = !gatewayConfigured
    ? STRINGS.modelCombobox.noGateway
    : loading && !selectedModel
      ? STRINGS.common.loading
      : selectedModel
        ? selectedModel.label
        : STRINGS.modelCombobox.placeholder;

  return (
    <RadixPopover.Root open={open} onOpenChange={handleOpenChange}>
      <RadixPopover.Trigger asChild>
        <button
          ref={triggerRef}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={popoverId}
          aria-haspopup="listbox"
          aria-label={STRINGS.modelCombobox.triggerAria}
          disabled={isTriggerDisabled}
          className={cn(
            "inline-flex h-10 max-w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-transparent px-3 text-label font-medium text-text transition-colors duration-150 ease-out",
            "hover:bg-secondary active:bg-border",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            "disabled:cursor-not-allowed disabled:opacity-40",
            open && "bg-secondary",
            className
          )}
        >
          <span
            className={cn(
              "max-w-model-label truncate",
              !selectedModel && "text-text-muted"
            )}
          >
            {triggerLabel}
          </span>
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-text-muted transition-transform duration-150 ease-out",
              open && "rotate-180"
            )}
            strokeWidth={1.5}
            aria-hidden="true"
          />
        </button>
      </RadixPopover.Trigger>

      <RadixPopover.Portal>
        <RadixPopover.Content
          id={popoverId}
          align="start"
          side="top"
          sideOffset={8}
          collisionPadding={16}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
          className={cn(
            "model-popover z-popover flex flex-col overflow-hidden rounded-lg border border-border bg-surface text-text",
            "data-[state=open]:motion-safe:animate-popover-in"
          )}
        >
          <Command
            label={STRINGS.modelCombobox.listboxLabel}
            shouldFilter={false}
            value={effectiveActiveValue}
            onValueChange={setActiveValue}
            loop
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
              <Search
                className="size-4 shrink-0 text-text-muted"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <Command.Input
                ref={inputRef}
                value={search}
                onValueChange={handleSearchChange}
                placeholder={STRINGS.modelCombobox.searchPlaceholder}
                aria-label={STRINGS.modelCombobox.searchLabel}
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-text placeholder:text-text-muted focus:outline-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => {
                    handleSearchChange("");
                    inputRef.current?.focus();
                  }}
                  aria-label={STRINGS.modelCombobox.clearSearchAria}
                  className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 ease-out hover:bg-secondary hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {loading ? (
              <div
                aria-busy="true"
                aria-label={STRINGS.modelCombobox.loadingLabel}
                className="flex flex-col gap-1 p-2"
              >
                {SKELETON_ROWS.map((row) => (
                  <div
                    key={row}
                    className="flex h-10 items-center justify-between gap-3 rounded-md px-3"
                  >
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton radius="full" className="h-5 w-14" />
                  </div>
                ))}
              </div>
            ) : error ? (
              <div className="flex flex-col items-center gap-3 px-4 py-6 text-center">
                <CircleAlert
                  className="size-6 text-danger"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-text">
                    {STRINGS.modelCombobox.errorTitle}
                  </p>
                  <p className="text-xs text-text-muted">{error}</p>
                </div>
                {onRetry ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onRetry}
                  >
                    {STRINGS.modelCombobox.retryButton}
                  </Button>
                ) : null}
              </div>
            ) : (
              <Command.List
                label={STRINGS.modelCombobox.listboxLabel}
                className="min-h-0 flex-1 overflow-y-auto p-1"
              >
                {filteredModels.length === 0 ? (
                  <div className="px-3 py-6 text-center text-sm text-text-muted">
                    {search.trim().length > 0
                      ? STRINGS.modelCombobox.emptySearch
                      : STRINGS.modelCombobox.emptyList}
                  </div>
                ) : (
                  filteredModels.map((model) => {
                    const isSelected = model.id === value;

                    return (
                      <Command.Item
                        key={model.id}
                        value={model.id}
                        disabled={!model.available}
                        aria-current={isSelected ? "true" : undefined}
                        onSelect={() => handleSelectModel(model.id)}
                        className={cn(
                          "flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 text-sm text-text outline-none transition-colors duration-150 ease-out select-none",
                          "data-[selected=true]:bg-secondary hover:bg-secondary",
                          "data-[disabled=true]:cursor-not-allowed data-[disabled=true]:opacity-40 data-[disabled=true]:hover:bg-transparent"
                        )}
                      >
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="truncate">{model.label}</span>
                          {model.supportsImage ? (
                            <Badge
                              variant="default"
                              className="h-5 border-border bg-secondary px-2 text-xs"
                              icon={
                                <ImageIcon
                                  className="size-3"
                                  strokeWidth={1.5}
                                />
                              }
                            >
                              {STRINGS.modelCombobox.imageBadge}
                            </Badge>
                          ) : null}
                          {!model.available ? (
                            <span className="shrink-0 text-xs text-text-muted">
                              {STRINGS.modelCombobox.unavailableLabel}
                            </span>
                          ) : null}
                        </span>
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                          {isSelected ? (
                            <Check
                              className="size-4 text-accent"
                              strokeWidth={2}
                              aria-label={STRINGS.modelCombobox.activeLabel}
                            />
                          ) : null}
                        </span>
                      </Command.Item>
                    );
                  })
                )}
              </Command.List>
            )}
          </Command>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
