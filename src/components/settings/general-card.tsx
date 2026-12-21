"use client";

import * as React from "react";
import { Button, Input, Switch, useToast } from "@/components/ui";
import { ApiClientError, updateSettings } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import {
  GENERAL_SETTINGS_LIMITS,
  type GeneralSettings,
  type SettingsResponse,
} from "@/types/settings";

export interface GeneralCardProps {
  general: GeneralSettings;
  onUpdated: (next: SettingsResponse) => void;
}

const SPEECH_LANG_PATTERN = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/;

export function GeneralCard({ general, onUpdated }: GeneralCardProps) {
  const { toast } = useToast();
  const [speechLang, setSpeechLang] = React.useState(general.speechLang);
  const [transcriptionModel, setTranscriptionModel] = React.useState(
    general.transcriptionModel
  );
  const [frameCount, setFrameCount] = React.useState(String(general.frameCount));
  const [contextBudget, setContextBudget] = React.useState(
    String(general.contextBudget)
  );
  const [autoReview, setAutoReview] = React.useState(general.autoReview);
  const [showCost, setShowCost] = React.useState(general.showCost);

  const [speechLangError, setSpeechLangError] = React.useState<
    string | undefined
  >();
  const [transcriptionError, setTranscriptionError] = React.useState<
    string | undefined
  >();
  const [frameCountError, setFrameCountError] = React.useState<
    string | undefined
  >();
  const [contextBudgetError, setContextBudgetError] = React.useState<
    string | undefined
  >();
  const [saving, setSaving] = React.useState(false);

  function clearErrors() {
    setSpeechLangError(undefined);
    setTranscriptionError(undefined);
    setFrameCountError(undefined);
    setContextBudgetError(undefined);
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }

    clearErrors();

    const trimmedLang = speechLang.trim();
    const parsedFrames = Number(frameCount);
    const parsedBudget = Number(contextBudget);

    let hasError = false;
    if (!SPEECH_LANG_PATTERN.test(trimmedLang)) {
      setSpeechLangError(STRINGS.settings.general.speechLangInvalidError);
      hasError = true;
    }
    if (
      !Number.isInteger(parsedFrames) ||
      parsedFrames < GENERAL_SETTINGS_LIMITS.frameCountMin ||
      parsedFrames > GENERAL_SETTINGS_LIMITS.frameCountMax
    ) {
      setFrameCountError(STRINGS.settings.general.frameCountRangeError);
      hasError = true;
    }
    if (
      !Number.isInteger(parsedBudget) ||
      parsedBudget < GENERAL_SETTINGS_LIMITS.contextBudgetMin ||
      parsedBudget > GENERAL_SETTINGS_LIMITS.contextBudgetMax
    ) {
      setContextBudgetError(STRINGS.settings.general.contextBudgetRangeError);
      hasError = true;
    }
    if (hasError) {
      return;
    }

    setSaving(true);
    try {
      const updated = await updateSettings({
        general: {
          speechLang: trimmedLang,
          transcriptionModel: transcriptionModel.trim(),
          frameCount: parsedFrames,
          contextBudget: parsedBudget,
          autoReview,
          showCost,
        },
      });
      onUpdated(updated);
      setSpeechLang(updated.general.speechLang);
      setTranscriptionModel(updated.general.transcriptionModel);
      setFrameCount(String(updated.general.frameCount));
      setContextBudget(String(updated.general.contextBudget));
      setAutoReview(updated.general.autoReview);
      setShowCost(updated.general.showCost);
      toast({
        variant: "success",
        title: STRINGS.settings.general.saveSuccess,
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fieldErrors?.["general.speechLang"]?.[0]) {
          setSpeechLangError(error.fieldErrors["general.speechLang"][0]);
        }
        if (error.fieldErrors?.["general.transcriptionModel"]?.[0]) {
          setTranscriptionError(
            error.fieldErrors["general.transcriptionModel"][0]
          );
        }
        if (error.fieldErrors?.["general.frameCount"]?.[0]) {
          setFrameCountError(error.fieldErrors["general.frameCount"][0]);
        }
        if (error.fieldErrors?.["general.contextBudget"]?.[0]) {
          setContextBudgetError(error.fieldErrors["general.contextBudget"][0]);
        }
        if (!error.fieldErrors) {
          toast({ variant: "error", title: error.message });
        }
      } else {
        toast({ variant: "error", title: STRINGS.settings.general.saveError });
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-text">
          {STRINGS.settings.sections.general.title}
        </h2>
        <p className="text-sm text-text-muted">
          {STRINGS.settings.sections.general.description}
        </p>
      </div>

      <form onSubmit={handleSave} className="flex flex-col gap-4" noValidate>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            name="speechLang"
            label={STRINGS.settings.general.speechLangLabel}
            placeholder={STRINGS.settings.general.speechLangPlaceholder}
            hint={STRINGS.settings.general.speechLangHint}
            value={speechLang}
            onChange={(event) => {
              setSpeechLang(event.target.value);
              if (speechLangError) {
                setSpeechLangError(undefined);
              }
            }}
            error={speechLangError}
            disabled={saving}
          />

          <Input
            name="transcriptionModel"
            label={STRINGS.settings.general.transcriptionModelLabel}
            placeholder={STRINGS.settings.general.transcriptionModelPlaceholder}
            hint={STRINGS.settings.general.transcriptionModelHint}
            value={transcriptionModel}
            onChange={(event) => {
              setTranscriptionModel(event.target.value);
              if (transcriptionError) {
                setTranscriptionError(undefined);
              }
            }}
            error={transcriptionError}
            disabled={saving}
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            name="frameCount"
            type="number"
            inputMode="numeric"
            min={GENERAL_SETTINGS_LIMITS.frameCountMin}
            max={GENERAL_SETTINGS_LIMITS.frameCountMax}
            step={1}
            className="tabular-nums"
            label={STRINGS.settings.general.frameCountLabel}
            hint={STRINGS.settings.general.frameCountHint}
            value={frameCount}
            onChange={(event) => {
              setFrameCount(event.target.value);
              if (frameCountError) {
                setFrameCountError(undefined);
              }
            }}
            error={frameCountError}
            disabled={saving}
          />

          <Input
            name="contextBudget"
            type="number"
            inputMode="numeric"
            min={GENERAL_SETTINGS_LIMITS.contextBudgetMin}
            max={GENERAL_SETTINGS_LIMITS.contextBudgetMax}
            step={1000}
            className="tabular-nums"
            label={STRINGS.settings.general.contextBudgetLabel}
            hint={STRINGS.settings.general.contextBudgetHint}
            value={contextBudget}
            onChange={(event) => {
              setContextBudget(event.target.value);
              if (contextBudgetError) {
                setContextBudgetError(undefined);
              }
            }}
            error={contextBudgetError}
            disabled={saving}
          />
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <Switch
            checked={autoReview}
            onCheckedChange={setAutoReview}
            label={STRINGS.settings.general.autoReviewLabel}
            description={STRINGS.settings.general.autoReviewDescription}
            disabled={saving}
          />
          <Switch
            checked={showCost}
            onCheckedChange={setShowCost}
            label={STRINGS.settings.general.showCostLabel}
            description={STRINGS.settings.general.showCostDescription}
            disabled={saving}
          />
        </div>

        <div className="flex items-center justify-end pt-2">
          <Button type="submit" variant="primary" loading={saving}>
            {STRINGS.common.save}
          </Button>
        </div>
      </form>
    </section>
  );
}
