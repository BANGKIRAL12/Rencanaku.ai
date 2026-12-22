"use client";

import * as React from "react";
import { Loader, Mic } from "lucide-react";
import { Tooltip as RadixTooltip } from "radix-ui";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, transcribeAudio } from "@/lib/api-client";
import { STRINGS } from "@/lib/strings";
import { cn } from "@/lib/utils";
import {
  audioFilenameForMimeType,
  createWebSpeechSession,
  detectVoiceCapabilities,
  formatRecordingDuration,
  getSpeechRecognitionConstructor,
  insertTranscriptAtCursor,
  isRecordingSizeAllowed,
  pickSupportedAudioMimeType,
  resolveVoiceInputMode,
  type SpeechErrorKind,
  type WebSpeechSessionController,
} from "@/lib/voice";
import {
  VOICE_LIMITS,
  type VoiceButtonState,
  type VoiceCapabilities,
} from "@/types/voice";

export interface MicButtonProps {
  value: string;
  onValueChange: (nextValue: string) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
  speechLang?: string;
  transcriptionModel?: string;
  maxLength?: number;
  disabled?: boolean;
  onUnauthorized?: () => void;
  className?: string;
}

const SERVER_CAPABILITIES: VoiceCapabilities = {
  isSecureContext: false,
  hasSpeechRecognition: false,
  hasMediaRecorder: false,
  hasGetUserMedia: false,
};

let cachedClientCapabilities: VoiceCapabilities | null = null;

function subscribeNoop(): () => void {
  return () => {};
}

function getClientCapabilitiesSnapshot(): VoiceCapabilities {
  if (!cachedClientCapabilities) {
    cachedClientCapabilities = detectVoiceCapabilities();
  }
  return cachedClientCapabilities;
}

function getServerCapabilitiesSnapshot(): VoiceCapabilities {
  return SERVER_CAPABILITIES;
}

function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) {
    return;
  }
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Abaikan error saat menutup track mikrofon.
    }
  }
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === "NotAllowedError" || name === "PermissionDeniedError";
}

function isDeviceMissingError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = (error as { name?: unknown }).name;
  return name === "NotFoundError" || name === "NotReadableError";
}

export function MicButton({
  value,
  onValueChange,
  textareaRef,
  speechLang = "id-ID",
  transcriptionModel = "",
  maxLength,
  disabled = false,
  onUnauthorized,
  className,
}: MicButtonProps) {
  const { toast } = useToast();
  const capabilities = React.useSyncExternalStore(
    subscribeNoop,
    getClientCapabilitiesSnapshot,
    getServerCapabilitiesSnapshot
  );

  const resolution = React.useMemo(
    () => resolveVoiceInputMode({ capabilities, transcriptionModel }),
    [capabilities, transcriptionModel]
  );

  const [state, setState] = React.useState<VoiceButtonState>("idle");
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);
  const [liveMessage, setLiveMessage] = React.useState("");

  const valueRef = React.useRef(value);
  const onValueChangeRef = React.useRef(onValueChange);
  const speechSessionRef = React.useRef<WebSpeechSessionController | null>(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const audioChunksRef = React.useRef<BlobPart[]>([]);
  const timerIntervalRef = React.useRef<number | null>(null);
  const maxDurationTimeoutRef = React.useRef<number | null>(null);
  const transcribeAbortRef = React.useRef<AbortController | null>(null);
  const caretRestoreFrameRef = React.useRef<number | null>(null);
  const mountedRef = React.useRef(true);
  const gatewayCursorRef = React.useRef<{ start: number; end: number } | null>(
    null
  );

  React.useEffect(() => {
    valueRef.current = value;
  }, [value]);

  React.useEffect(() => {
    onValueChangeRef.current = onValueChange;
  }, [onValueChange]);

  const clearRecordingTimers = React.useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (maxDurationTimeoutRef.current !== null) {
      window.clearTimeout(maxDurationTimeoutRef.current);
      maxDurationTimeoutRef.current = null;
    }
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRecordingTimers();
      if (caretRestoreFrameRef.current !== null) {
        window.cancelAnimationFrame(caretRestoreFrameRef.current);
        caretRestoreFrameRef.current = null;
      }
      speechSessionRef.current?.abort();
      speechSessionRef.current = null;
      transcribeAbortRef.current?.abort();
      transcribeAbortRef.current = null;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        try {
          recorder.stop();
        } catch {
          // Abaikan error saat menghentikan perekam pada unmount.
        }
      }
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
    };
  }, [clearRecordingTimers]);

  const scheduleCaretRestore = React.useCallback(
    (caret: number) => {
      const target = textareaRef?.current;
      if (!target || typeof window === "undefined") {
        return;
      }
      if (caretRestoreFrameRef.current !== null) {
        window.cancelAnimationFrame(caretRestoreFrameRef.current);
      }
      caretRestoreFrameRef.current = window.requestAnimationFrame(() => {
        caretRestoreFrameRef.current = null;
        try {
          if (document.activeElement === target) {
            target.setSelectionRange(caret, caret);
          }
        } catch {
          // Abaikan bila elemen tidak mendukung setSelectionRange.
        }
      });
    },
    [textareaRef]
  );

  const reportSpeechError = React.useCallback(
    (kind: SpeechErrorKind) => {
      if (!mountedRef.current || kind === "aborted") {
        return;
      }
      if (kind === "permission-denied") {
        toast({
          title: STRINGS.voice.permissionDeniedTitle,
          description: STRINGS.voice.permissionDeniedDescription,
          variant: "error",
        });
        return;
      }
      if (kind === "audio-capture") {
        toast({
          title: STRINGS.voice.audioCaptureTitle,
          description: STRINGS.voice.audioCaptureDescription,
          variant: "error",
        });
        return;
      }
      if (kind === "network") {
        toast({
          title: STRINGS.voice.networkErrorTitle,
          description: STRINGS.voice.networkErrorDescription,
          variant: "error",
        });
        return;
      }
      if (kind === "no-speech") {
        toast({
          title: STRINGS.voice.noSpeechTitle,
          description: STRINGS.voice.noSpeechDescription,
          variant: "info",
        });
        return;
      }
      toast({
        title: STRINGS.voice.genericSpeechError,
        variant: "error",
      });
    },
    [toast]
  );

  const readCurrentCursor = React.useCallback((): {
    start: number;
    end: number;
  } => {
    const el = textareaRef?.current;
    const len = valueRef.current.length;
    if (!el) {
      return { start: len, end: len };
    }
    const start =
      typeof el.selectionStart === "number" ? el.selectionStart : len;
    const end = typeof el.selectionEnd === "number" ? el.selectionEnd : start;
    return {
      start: Math.max(0, Math.min(len, start)),
      end: Math.max(0, Math.min(len, end)),
    };
  }, [textareaRef]);

  const startWebSpeech = React.useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      toast({
        title: STRINGS.voice.unsupportedBrowserTooltip,
        variant: "warning",
      });
      return;
    }

    const cursor = readCurrentCursor();
    const session = createWebSpeechSession({
      RecognitionCtor,
      lang: speechLang,
      baseText: valueRef.current,
      cursorStart: cursor.start,
      cursorEnd: cursor.end,
      maxLength,
      callbacks: {
        onStart: () => {
          if (!mountedRef.current) {
            return;
          }
          setState("recording");
          setElapsedSeconds(0);
          setLiveMessage(STRINGS.voice.recordingAnnouncement);
        },
        onUpdate: (result) => {
          if (!mountedRef.current) {
            return;
          }
          valueRef.current = result.text;
          onValueChangeRef.current(result.text);
          scheduleCaretRestore(result.caret);
        },
        onError: (kind) => {
          reportSpeechError(kind);
        },
        onEnd: () => {
          speechSessionRef.current = null;
          if (!mountedRef.current) {
            return;
          }
          setState("idle");
          setElapsedSeconds(0);
          setLiveMessage(STRINGS.voice.recordingStoppedAnnouncement);
        },
      },
    });

    speechSessionRef.current = session;
    setState("recording");
    setElapsedSeconds(0);
    setLiveMessage(STRINGS.voice.recordingAnnouncement);

    const started = session.start();
    if (!started) {
      speechSessionRef.current = null;
      if (mountedRef.current) {
        setState("idle");
      }
    }
  }, [
    maxLength,
    readCurrentCursor,
    reportSpeechError,
    scheduleCaretRestore,
    speechLang,
    toast,
  ]);

  const uploadRecordedAudio = React.useCallback(
    async (blob: Blob, mimeType: string) => {
      if (!mountedRef.current) {
        return;
      }

      if (blob.size === 0) {
        setState("idle");
        setElapsedSeconds(0);
        toast({
          title: STRINGS.voice.emptyRecordingError,
          variant: "warning",
        });
        return;
      }

      if (!isRecordingSizeAllowed(blob.size)) {
        setState("idle");
        setElapsedSeconds(0);
        toast({
          title: STRINGS.voice.tooLargeError,
          variant: "error",
        });
        return;
      }

      const controller = new AbortController();
      transcribeAbortRef.current = controller;
      setState("transcribing");
      setElapsedSeconds(0);
      setLiveMessage(STRINGS.voice.transcribingLabel);

      try {
        const filename = audioFilenameForMimeType(mimeType || blob.type);
        const result = await transcribeAudio({
          audio: blob,
          filename,
          signal: controller.signal,
        });

        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }

        const transcript = result.text.trim();
        if (!transcript) {
          toast({
            title: STRINGS.voice.transcribeEmpty,
            variant: "info",
          });
          return;
        }

        const anchor = gatewayCursorRef.current ?? readCurrentCursor();
        const inserted = insertTranscriptAtCursor({
          baseText: valueRef.current,
          cursorStart: anchor.start,
          cursorEnd: anchor.end,
          transcript,
          maxLength,
        });

        valueRef.current = inserted.text;
        onValueChangeRef.current(inserted.text);
        scheduleCaretRestore(inserted.caret);
        toast({
          title: STRINGS.voice.transcribeSuccess,
          variant: "success",
        });
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted) {
          return;
        }
        if (error instanceof ApiClientError && error.status === 401) {
          onUnauthorized?.();
          return;
        }
        if (
          error instanceof ApiClientError &&
          (error.status === 404 || error.status === 501)
        ) {
          toast({
            title: STRINGS.voice.gatewayUnsupported,
            variant: "error",
          });
          return;
        }
        const description =
          error instanceof ApiClientError ? error.message : undefined;
        toast({
          title:
            description === STRINGS.voice.gatewayUnsupported
              ? STRINGS.voice.gatewayUnsupported
              : STRINGS.voice.transcribeFailed,
          description:
            description && description !== STRINGS.voice.gatewayUnsupported
              ? description
              : undefined,
          variant: "error",
        });
      } finally {
        if (transcribeAbortRef.current === controller) {
          transcribeAbortRef.current = null;
        }
        gatewayCursorRef.current = null;
        if (mountedRef.current) {
          setState("idle");
          setElapsedSeconds(0);
          setLiveMessage(STRINGS.voice.recordingStoppedAnnouncement);
        }
      }
    },
    [maxLength, onUnauthorized, readCurrentCursor, scheduleCaretRestore, toast]
  );

  const stopGatewayRecording = React.useCallback(() => {
    clearRecordingTimers();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        stopMediaStream(mediaStreamRef.current);
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        if (mountedRef.current) {
          setState("idle");
          setElapsedSeconds(0);
        }
      }
      return;
    }
    stopMediaStream(mediaStreamRef.current);
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
    if (mountedRef.current) {
      setState("idle");
      setElapsedSeconds(0);
    }
  }, [clearRecordingTimers]);

  const startGatewayRecording = React.useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      typeof navigator.mediaDevices?.getUserMedia !== "function" ||
      typeof MediaRecorder === "undefined"
    ) {
      toast({
        title: capabilities.isSecureContext
          ? STRINGS.voice.unsupportedBrowserTooltip
          : STRINGS.voice.mediaUnavailableTitle,
        description: capabilities.isSecureContext
          ? undefined
          : STRINGS.voice.mediaUnavailableDescription,
        variant: "warning",
      });
      return;
    }

    gatewayCursorRef.current = readCurrentCursor();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      if (!mountedRef.current) {
        return;
      }
      if (isPermissionDeniedError(error)) {
        toast({
          title: STRINGS.voice.permissionDeniedTitle,
          description: STRINGS.voice.permissionDeniedDescription,
          variant: "error",
        });
        return;
      }
      if (isDeviceMissingError(error)) {
        toast({
          title: STRINGS.voice.audioCaptureTitle,
          description: STRINGS.voice.audioCaptureDescription,
          variant: "error",
        });
        return;
      }
      toast({
        title: STRINGS.voice.mediaUnavailableTitle,
        description: STRINGS.voice.mediaUnavailableDescription,
        variant: "error",
      });
      return;
    }

    if (!mountedRef.current) {
      stopMediaStream(stream);
      return;
    }

    const mimeType = pickSupportedAudioMimeType(
      typeof MediaRecorder.isTypeSupported === "function"
        ? (type) => MediaRecorder.isTypeSupported(type)
        : undefined
    );

    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch {
      stopMediaStream(stream);
      toast({
        title: STRINGS.voice.unsupportedBrowserTooltip,
        variant: "error",
      });
      return;
    }

    mediaStreamRef.current = stream;
    mediaRecorderRef.current = recorder;
    audioChunksRef.current = [];

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        audioChunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      clearRecordingTimers();
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      if (mountedRef.current) {
        setState("idle");
        setElapsedSeconds(0);
        toast({
          title: STRINGS.voice.genericSpeechError,
          variant: "error",
        });
      }
    };

    recorder.onstop = () => {
      clearRecordingTimers();
      const recordedMime = recorder.mimeType || mimeType || "audio/webm";
      const blob = new Blob(audioChunksRef.current, { type: recordedMime });
      audioChunksRef.current = [];
      stopMediaStream(mediaStreamRef.current);
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      void uploadRecordedAudio(blob, recordedMime);
    };

    try {
      recorder.start();
    } catch {
      stopMediaStream(stream);
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      toast({
        title: STRINGS.voice.genericSpeechError,
        variant: "error",
      });
      return;
    }

    const startedAt = Date.now();
    setState("recording");
    setElapsedSeconds(0);
    setLiveMessage(STRINGS.voice.recordingAnnouncement);

    timerIntervalRef.current = window.setInterval(() => {
      if (!mountedRef.current) {
        return;
      }
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      setElapsedSeconds(Math.min(VOICE_LIMITS.maxRecordingSeconds, seconds));
    }, 500);

    maxDurationTimeoutRef.current = window.setTimeout(() => {
      if (!mountedRef.current) {
        return;
      }
      toast({
        title: STRINGS.voice.maxDurationReached,
        variant: "info",
      });
      stopGatewayRecording();
    }, VOICE_LIMITS.maxRecordingMs);
  }, [
    capabilities.isSecureContext,
    clearRecordingTimers,
    readCurrentCursor,
    stopGatewayRecording,
    toast,
    uploadRecordedAudio,
  ]);

  const isDisabled =
    disabled || resolution.mode === "disabled" || state === "transcribing";

  const tooltipText =
    state === "transcribing"
      ? STRINGS.voice.transcribingLabel
      : state === "recording"
        ? resolution.mode === "gateway"
          ? STRINGS.voice.stopAriaWithTime(
              formatRecordingDuration(elapsedSeconds)
            )
          : STRINGS.voice.stopAria
        : resolution.mode === "disabled"
          ? resolution.disabledReason === "insecure-context"
            ? STRINGS.voice.insecureContextTooltip
            : STRINGS.voice.unsupportedBrowserTooltip
          : resolution.mode === "gateway"
            ? STRINGS.voice.gatewayModeTooltip
            : STRINGS.voice.webSpeechTooltip;

  const ariaLabel =
    state === "transcribing"
      ? STRINGS.voice.transcribingLabel
      : state === "recording"
        ? resolution.mode === "gateway"
          ? STRINGS.voice.stopAriaWithTime(
              formatRecordingDuration(elapsedSeconds)
            )
          : STRINGS.voice.stopAria
        : resolution.mode === "disabled"
          ? resolution.disabledReason === "insecure-context"
            ? STRINGS.voice.insecureContextTooltip
            : STRINGS.voice.unsupportedBrowserTooltip
          : resolution.mode === "gateway"
            ? STRINGS.voice.startGatewayAria
            : STRINGS.voice.startAria;

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (isDisabled) {
      event.preventDefault();
      return;
    }

    if (state === "recording") {
      if (speechSessionRef.current) {
        speechSessionRef.current.stop();
        return;
      }
      if (mediaRecorderRef.current) {
        stopGatewayRecording();
        return;
      }
      setState("idle");
      return;
    }

    if (resolution.mode === "web-speech") {
      startWebSpeech();
      return;
    }

    if (resolution.mode === "gateway") {
      void startGatewayRecording();
    }
  };

  return (
    <div className="relative flex items-center gap-2">
      {state === "transcribing" ? (
        <span className="text-xs font-medium text-text-muted">
          {STRINGS.voice.transcribingLabel}
        </span>
      ) : state === "recording" && resolution.mode === "gateway" ? (
        <span className="text-xs font-medium text-text-muted tabular-nums">
          {formatRecordingDuration(elapsedSeconds)}
        </span>
      ) : null}

      <span className="sr-only" aria-live="polite">
        {liveMessage}
      </span>

      <RadixTooltip.Provider delayDuration={200}>
        <RadixTooltip.Root>
          <RadixTooltip.Trigger asChild>
            <button
              type="button"
              aria-disabled={isDisabled ? "true" : undefined}
              aria-busy={state === "transcribing" ? "true" : undefined}
              aria-pressed={state === "recording"}
              aria-label={ariaLabel}
              data-voice-mode={resolution.mode}
              data-voice-state={state}
              onClick={handleClick}
              className={cn(
                "relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition-colors duration-150 ease-out",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                state === "recording"
                  ? "cursor-pointer bg-accent-subtle text-accent"
                  : isDisabled
                    ? "cursor-not-allowed text-text opacity-40"
                    : "cursor-pointer text-text hover:bg-secondary active:bg-border",
                className
              )}
            >
              {state === "recording" ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-md border border-accent opacity-40 motion-safe:animate-mic-ring motion-reduce:animate-none"
                />
              ) : null}
              {state === "transcribing" ? (
                <Loader
                  className="size-4 shrink-0 motion-safe:animate-spinner"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              ) : (
                <Mic
                  className="size-5 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              )}
            </button>
          </RadixTooltip.Trigger>
          <RadixTooltip.Portal>
            <RadixTooltip.Content
              side="top"
              sideOffset={8}
              collisionPadding={16}
              className="z-toast rounded-md border border-border bg-surface px-3 py-2 text-xs text-text"
            >
              {tooltipText}
            </RadixTooltip.Content>
          </RadixTooltip.Portal>
        </RadixTooltip.Root>
      </RadixTooltip.Provider>
    </div>
  );
}
