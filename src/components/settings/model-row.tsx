"use client";

import * as React from "react";
import { Check, Image as ImageIcon, TriangleAlert } from "lucide-react";
import { Badge, Button, Input, Switch, useToast } from "@/components/ui";
import { ApiClientError, updateModel } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { MODEL_LIMITS, type ModelRecord } from "@/types/models";

export interface ModelRowProps {
  model: ModelRecord;
  isDefault: boolean;
  settingDefault: boolean;
  onModelUpdated: (updated: ModelRecord) => void;
  onSetDefault: (model: ModelRecord) => void;
}

function formatPriceInput(value: number | null): string {
  return value === null ? "" : String(value);
}

function parsePriceValue(
  raw: string
): { ok: true; value: number | null } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  const normalized = trimmed.replace(",", ".");
  const numeric = Number(normalized);
  if (
    !Number.isFinite(numeric) ||
    numeric < MODEL_LIMITS.priceMin ||
    numeric > MODEL_LIMITS.priceMax
  ) {
    return { ok: false, message: STRINGS.settings.model.priceInvalidError };
  }
  return { ok: true, value: numeric };
}

export function ModelRow({
  model,
  isDefault,
  settingDefault,
  onModelUpdated,
  onSetDefault,
}: ModelRowProps) {
  const { toast } = useToast();
  const [priceIn, setPriceIn] = React.useState(formatPriceInput(model.priceIn));
  const [priceOut, setPriceOut] = React.useState(
    formatPriceInput(model.priceOut)
  );
  const [priceInError, setPriceInError] = React.useState<string | undefined>();
  const [priceOutError, setPriceOutError] = React.useState<
    string | undefined
  >();
  const [savingImage, setSavingImage] = React.useState(false);
  const [savingPrice, setSavingPrice] = React.useState(false);

  const busy = savingImage || savingPrice || settingDefault;
  const priceDirty =
    priceIn.trim() !== formatPriceInput(model.priceIn) ||
    priceOut.trim() !== formatPriceInput(model.priceOut);

  async function handleToggleImage(checked: boolean) {
    if (savingImage) {
      return;
    }
    setSavingImage(true);
    try {
      const result = await updateModel(model.id, { supportsImage: checked });
      onModelUpdated(result.model);
      toast({
        variant: "success",
        title: STRINGS.settings.model.imageUpdateSuccess(
          result.model.label,
          result.model.supportsImage
        ),
      });
    } catch (error) {
      const message =
        error instanceof ApiClientError
          ? error.message
          : STRINGS.settings.model.saveModelError;
      toast({ variant: "error", title: message });
    } finally {
      setSavingImage(false);
    }
  }

  async function handleSavePrices(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingPrice) {
      return;
    }

    setPriceInError(undefined);
    setPriceOutError(undefined);

    const parsedIn = parsePriceValue(priceIn);
    const parsedOut = parsePriceValue(priceOut);

    if (!parsedIn.ok) {
      setPriceInError(parsedIn.message);
    }
    if (!parsedOut.ok) {
      setPriceOutError(parsedOut.message);
    }
    if (!parsedIn.ok || !parsedOut.ok) {
      return;
    }

    setSavingPrice(true);
    try {
      const result = await updateModel(model.id, {
        priceIn: parsedIn.value,
        priceOut: parsedOut.value,
      });
      setPriceIn(formatPriceInput(result.model.priceIn));
      setPriceOut(formatPriceInput(result.model.priceOut));
      onModelUpdated(result.model);
      toast({
        variant: "success",
        title: STRINGS.settings.model.savePricesSuccess(result.model.label),
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fieldErrors?.priceIn?.[0]) {
          setPriceInError(error.fieldErrors.priceIn[0]);
        }
        if (error.fieldErrors?.priceOut?.[0]) {
          setPriceOutError(error.fieldErrors.priceOut[0]);
        }
        if (!error.fieldErrors?.priceIn && !error.fieldErrors?.priceOut) {
          toast({ variant: "error", title: error.message });
        }
      } else {
        toast({
          variant: "error",
          title: STRINGS.settings.model.saveModelError,
        });
      }
    } finally {
      setSavingPrice(false);
    }
  }

  return (
    <li
      className={
        model.available
          ? "flex flex-col gap-3 p-4"
          : "flex flex-col gap-3 bg-secondary p-4 opacity-70"
      }
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold text-text">
              {model.label}
            </span>
            {isDefault ? (
              <Badge
                variant="done"
                icon={<Check className="size-4" strokeWidth={1.5} />}
              >
                {STRINGS.settings.model.defaultBadge}
              </Badge>
            ) : null}
            {!model.available ? (
              <Badge
                variant="warning"
                icon={<TriangleAlert className="size-4" strokeWidth={1.5} />}
              >
                {STRINGS.settings.model.unavailableBadge}
              </Badge>
            ) : null}
            {model.supportsImage ? (
              <Badge
                variant="mvp"
                icon={<ImageIcon className="size-4" strokeWidth={1.5} />}
              >
                {STRINGS.settings.model.imageBadge}
              </Badge>
            ) : null}
            {model.capabilitySource === "manual" ? (
              <Badge variant="default">
                {STRINGS.settings.model.manualBadge}
              </Badge>
            ) : null}
          </div>
          <span className="truncate font-mono text-xs text-text-muted">
            {model.id}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!isDefault ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={settingDefault}
              disabled={!model.available || busy}
              onClick={() => onSetDefault(model)}
            >
              {STRINGS.settings.model.setDefaultButton}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-3">
        <Switch
          checked={model.supportsImage}
          onCheckedChange={(checked) => void handleToggleImage(checked)}
          label={STRINGS.settings.model.supportsImageLabel}
          description={
            model.capabilitySource === "manual"
              ? STRINGS.settings.model.manualBadge
              : STRINGS.settings.model.autoBadge
          }
          aria-label={STRINGS.settings.model.supportsImageAria(model.label)}
          disabled={savingImage}
        />

        <form
          onSubmit={(event) => void handleSavePrices(event)}
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
          noValidate
        >
          <Input
            name={`priceIn-${model.id}`}
            type="number"
            inputMode="decimal"
            min={MODEL_LIMITS.priceMin}
            max={MODEL_LIMITS.priceMax}
            step="any"
            className="tabular-nums"
            label={STRINGS.settings.model.priceInLabel}
            placeholder={STRINGS.settings.model.pricePlaceholder}
            value={priceIn}
            onChange={(event) => {
              setPriceIn(event.target.value);
              if (priceInError) {
                setPriceInError(undefined);
              }
            }}
            error={priceInError}
            disabled={savingPrice}
          />
          <Input
            name={`priceOut-${model.id}`}
            type="number"
            inputMode="decimal"
            min={MODEL_LIMITS.priceMin}
            max={MODEL_LIMITS.priceMax}
            step="any"
            className="tabular-nums"
            label={STRINGS.settings.model.priceOutLabel}
            placeholder={STRINGS.settings.model.pricePlaceholder}
            value={priceOut}
            onChange={(event) => {
              setPriceOut(event.target.value);
              if (priceOutError) {
                setPriceOutError(undefined);
              }
            }}
            error={priceOutError}
            disabled={savingPrice}
          />
          <Button
            type="submit"
            variant="secondary"
            loading={savingPrice}
            disabled={!priceDirty || savingPrice}
            className="shrink-0 self-start sm:self-auto"
          >
            {STRINGS.settings.model.savePricesButton}
          </Button>
        </form>
      </div>
    </li>
  );
}
