"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ApiClientError,
  loginWithPassword,
  setupPassword,
} from "@/lib/api-client";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import { STRINGS } from "@/lib/strings";

const MIN_PASSWORD_LENGTH = 10;

export interface LoginFormProps {
  initialMode: "setup" | "login";
  nextPath: string;
}

export function LoginForm({ initialMode, nextPath }: LoginFormProps) {
  const router = useRouter();
  const [mode, setMode] = React.useState<"setup" | "login">(initialMode);
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [passwordError, setPasswordError] = React.useState<string | undefined>();
  const [confirmError, setConfirmError] = React.useState<string | undefined>();
  const [formError, setFormError] = React.useState<string | undefined>();
  const [infoNotice, setInfoNotice] = React.useState<string | undefined>();
  const [submitting, setSubmitting] = React.useState(false);

  const isSetup = mode === "setup";
  const safeNext = sanitizeNextPath(nextPath);

  function clearErrors() {
    setPasswordError(undefined);
    setConfirmError(undefined);
    setFormError(undefined);
    setInfoNotice(undefined);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }

    clearErrors();

    if (isSetup) {
      let valid = true;
      if (password.length < MIN_PASSWORD_LENGTH) {
        setPasswordError(STRINGS.login.minLengthError);
        valid = false;
      }
      if (password !== confirm) {
        setConfirmError(STRINGS.login.confirmMismatchError);
        valid = false;
      }
      if (!valid) {
        return;
      }
    } else if (!password) {
      setPasswordError(STRINGS.login.passwordRequiredError);
      return;
    }

    let redirecting = false;
    setSubmitting(true);
    try {
      let target = safeNext;
      if (isSetup) {
        await setupPassword({ password, confirm });
      } else {
        const result = await loginWithPassword({ password, next: safeNext });
        target = sanitizeNextPath(result.next);
      }
      redirecting = true;
      router.replace(target);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (isSetup && error.code === "ALREADY_CONFIGURED") {
          setMode("login");
          setPassword("");
          setConfirm("");
          setInfoNotice(STRINGS.login.alreadyConfiguredNotice);
          return;
        }

        if (error.fieldErrors?.password?.[0]) {
          setPasswordError(error.fieldErrors.password[0]);
        }
        if (error.fieldErrors?.confirm?.[0]) {
          setConfirmError(error.fieldErrors.confirm[0]);
        }

        if (error.code === "INVALID_CREDENTIALS") {
          setPasswordError(error.message);
          return;
        }

        if (!error.fieldErrors?.password && !error.fieldErrors?.confirm) {
          setFormError(error.message);
        }
      } else {
        setFormError(STRINGS.login.networkError);
      }
    } finally {
      if (!redirecting) {
        setSubmitting(false);
      }
    }
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-text">
          {isSetup ? STRINGS.login.setupTitle : STRINGS.login.title}
        </h1>
        <p className="text-sm text-text-muted">
          {isSetup ? STRINGS.login.setupSubtitle : STRINGS.login.subtitle}
        </p>
      </div>

      {infoNotice ? <Banner variant="info">{infoNotice}</Banner> : null}
      {formError ? <Banner variant="danger">{formError}</Banner> : null}

      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          name="password"
          type="password"
          label={STRINGS.login.passwordLabel}
          placeholder={
            isSetup
              ? STRINGS.login.newPasswordPlaceholder
              : STRINGS.login.passwordPlaceholder
          }
          autoComplete={isSetup ? "new-password" : "current-password"}
          autoFocus
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (passwordError) {
              setPasswordError(undefined);
            }
          }}
          error={passwordError}
          disabled={submitting}
          required
        />

        {isSetup ? (
          <Input
            name="confirm"
            type="password"
            label={STRINGS.login.confirmLabel}
            placeholder={STRINGS.login.confirmPlaceholder}
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              if (confirmError) {
                setConfirmError(undefined);
              }
            }}
            error={confirmError}
            disabled={submitting}
            required
          />
        ) : null}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={submitting}
        >
          {isSetup ? STRINGS.login.submitSetup : STRINGS.login.submitLogin}
        </Button>
      </form>
    </div>
  );
}
