"use client";

import * as React from "react";
import { Banner, Button, Input, useToast } from "@/components/ui";
import { ApiClientError, changePassword } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";

const MIN_PASSWORD_LENGTH = 10;

export function SecurityCard() {
  const { toast } = useToast();
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [confirm, setConfirm] = React.useState("");

  const [currentError, setCurrentError] = React.useState<string | undefined>();
  const [nextError, setNextError] = React.useState<string | undefined>();
  const [confirmError, setConfirmError] = React.useState<string | undefined>();
  const [formError, setFormError] = React.useState<string | undefined>();
  const [saving, setSaving] = React.useState(false);

  function clearErrors() {
    setCurrentError(undefined);
    setNextError(undefined);
    setConfirmError(undefined);
    setFormError(undefined);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }

    clearErrors();

    let hasError = false;
    if (!current) {
      setCurrentError(STRINGS.settings.security.currentRequiredError);
      hasError = true;
    }
    if (next.length < MIN_PASSWORD_LENGTH) {
      setNextError(STRINGS.login.minLengthError);
      hasError = true;
    }
    if (next !== confirm) {
      setConfirmError(STRINGS.login.confirmMismatchError);
      hasError = true;
    }
    if (hasError) {
      return;
    }

    setSaving(true);
    try {
      await changePassword({ current, next, confirm });
      setCurrent("");
      setNext("");
      setConfirm("");
      toast({
        variant: "success",
        title: STRINGS.settings.security.saveSuccess,
      });
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === "INVALID_CREDENTIALS") {
          setCurrentError(error.message);
          return;
        }
        if (error.fieldErrors?.current?.[0]) {
          setCurrentError(error.fieldErrors.current[0]);
        }
        if (error.fieldErrors?.next?.[0]) {
          setNextError(error.fieldErrors.next[0]);
        }
        if (error.fieldErrors?.confirm?.[0]) {
          setConfirmError(error.fieldErrors.confirm[0]);
        }
        if (
          !error.fieldErrors?.current &&
          !error.fieldErrors?.next &&
          !error.fieldErrors?.confirm
        ) {
          setFormError(error.message);
        }
      } else {
        setFormError(STRINGS.settings.security.saveError);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 md:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold text-text">
          {STRINGS.settings.sections.security.title}
        </h2>
        <p className="text-sm text-text-muted">
          {STRINGS.settings.sections.security.description}
        </p>
      </div>

      {formError ? <Banner variant="danger">{formError}</Banner> : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          name="currentPassword"
          type="password"
          label={STRINGS.settings.security.currentLabel}
          placeholder={STRINGS.settings.security.currentPlaceholder}
          autoComplete="current-password"
          value={current}
          onChange={(event) => {
            setCurrent(event.target.value);
            if (currentError) {
              setCurrentError(undefined);
            }
          }}
          error={currentError}
          disabled={saving}
        />

        <Input
          name="newPassword"
          type="password"
          label={STRINGS.settings.security.nextLabel}
          placeholder={STRINGS.settings.security.nextPlaceholder}
          hint={STRINGS.settings.security.nextHint}
          autoComplete="new-password"
          value={next}
          onChange={(event) => {
            setNext(event.target.value);
            if (nextError) {
              setNextError(undefined);
            }
          }}
          error={nextError}
          disabled={saving}
        />

        <Input
          name="confirmPassword"
          type="password"
          label={STRINGS.settings.security.confirmLabel}
          placeholder={STRINGS.settings.security.confirmPlaceholder}
          autoComplete="new-password"
          value={confirm}
          onChange={(event) => {
            setConfirm(event.target.value);
            if (confirmError) {
              setConfirmError(undefined);
            }
          }}
          error={confirmError}
          disabled={saving}
        />

        <div className="flex items-center justify-end pt-2">
          <Button type="submit" variant="primary" loading={saving}>
            {STRINGS.common.save}
          </Button>
        </div>
      </form>
    </section>
  );
}
