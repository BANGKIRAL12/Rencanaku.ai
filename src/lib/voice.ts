import {
  VOICE_LIMITS,
  type VoiceCapabilities,
  type VoiceModeResolution,
} from "@/types/voice";

export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike | undefined;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export type SpeechErrorKind =
  | "permission-denied"
  | "audio-capture"
  | "network"
  | "no-speech"
  | "aborted"
  | "unknown";

interface WindowWithSpeech {
  isSecureContext?: boolean;
  location?: { hostname?: string; protocol?: string };
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
  MediaRecorder?: { isTypeSupported?: (mimeType: string) => boolean };
  navigator?: { mediaDevices?: { getUserMedia?: unknown } };
}

export function isLocalhostHostname(hostname: string | undefined): boolean {
  if (!hostname) {
    return false;
  }
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "[::1]" ||
    normalized === "::1" ||
    normalized.endsWith(".localhost")
  );
}

export function getSpeechRecognitionConstructor(
  win?: WindowWithSpeech | null
): SpeechRecognitionConstructor | null {
  const target =
    win !== undefined
      ? win
      : typeof window !== "undefined"
        ? (window as unknown as WindowWithSpeech)
        : null;

  if (!target) {
    return null;
  }
  if (typeof target.SpeechRecognition === "function") {
    return target.SpeechRecognition;
  }
  if (typeof target.webkitSpeechRecognition === "function") {
    return target.webkitSpeechRecognition;
  }
  return null;
}

export function detectVoiceCapabilities(
  win?: WindowWithSpeech | null
): VoiceCapabilities {
  const target =
    win !== undefined
      ? win
      : typeof window !== "undefined"
        ? (window as unknown as WindowWithSpeech)
        : null;

  if (!target) {
    return {
      isSecureContext: false,
      hasSpeechRecognition: false,
      hasMediaRecorder: false,
      hasGetUserMedia: false,
    };
  }

  const secureByFlag = target.isSecureContext === true;
  const secureByHost =
    target.location?.protocol === "https:" ||
    isLocalhostHostname(target.location?.hostname);

  // Bila isSecureContext secara eksplisit false, hormati sinyal browser kecuali host benar-benar https/localhost.
  const isSecureContext = secureByFlag || (target.isSecureContext !== false && secureByHost);

  return {
    isSecureContext,
    hasSpeechRecognition: getSpeechRecognitionConstructor(target) !== null,
    hasMediaRecorder: typeof target.MediaRecorder !== "undefined",
    hasGetUserMedia:
      typeof target.navigator?.mediaDevices?.getUserMedia === "function",
  };
}

/**
 * Aturan pemilihan mode mikrofon (FR-13 & FR-14):
 * 1. Konteks aman + browser mendukung Web Speech API -> "web-speech".
 * 2. Konteks tidak aman (HTTP selain localhost) atau API tidak ada ->
 *    "gateway" bila model transkripsi diatur, selain itu "disabled" dengan alasan spesifik.
 */
export function resolveVoiceInputMode(input: {
  capabilities: VoiceCapabilities;
  transcriptionModel: string;
}): VoiceModeResolution {
  const { capabilities } = input;
  const hasTranscriptionModel = input.transcriptionModel.trim().length > 0;

  if (capabilities.isSecureContext && capabilities.hasSpeechRecognition) {
    return { mode: "web-speech", disabledReason: null };
  }

  if (hasTranscriptionModel) {
    return { mode: "gateway", disabledReason: null };
  }

  if (!capabilities.isSecureContext) {
    return { mode: "disabled", disabledReason: "insecure-context" };
  }

  return { mode: "disabled", disabledReason: "unsupported" };
}

export function extractSpeechLanguageTag(speechLang: string): string | null {
  const trimmed = speechLang.trim();
  if (!trimmed) {
    return null;
  }
  const primary = trimmed.split(/[-_]/)[0]?.toLowerCase() ?? "";
  if (/^[a-z]{2,3}$/.test(primary)) {
    return primary;
  }
  return null;
}

export function formatRecordingDuration(seconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function pickSupportedAudioMimeType(
  isTypeSupported?: (mimeType: string) => boolean
): string {
  if (typeof isTypeSupported !== "function") {
    return "audio/webm;codecs=opus";
  }

  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];

  for (const candidate of candidates) {
    try {
      if (isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Lewati kandidat yang ditolak browser.
    }
  }

  return "";
}

export function audioFilenameForMimeType(mimeType: string): string {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/ogg") {
    return "rekaman.ogg";
  }
  if (base === "audio/mp4" || base === "audio/x-m4a") {
    return "rekaman.m4a";
  }
  if (base === "audio/wav" || base === "audio/x-wav") {
    return "rekaman.wav";
  }
  if (base === "audio/mpeg" || base === "audio/mp3") {
    return "rekaman.mp3";
  }
  return "rekaman.webm";
}

export function normalizeSpeechError(errorCode: string): SpeechErrorKind {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "permission-denied";
    case "audio-capture":
      return "audio-capture";
    case "network":
      return "network";
    case "no-speech":
      return "no-speech";
    case "aborted":
      return "aborted";
    default:
      return "unknown";
  }
}

export interface InsertTextResult {
  text: string;
  caret: number;
  inserted: string;
}

/**
 * Menyisipkan transkrip pada posisi kursor tanpa menghapus teks yang sudah ada.
 * Bila ada seleksi aktif, teks baru disisipkan tepat setelah akhir seleksi agar
 * teks terpilih tetap aman tidak terhapus.
 */
export function insertTranscriptAtCursor(input: {
  baseText: string;
  cursorStart: number;
  cursorEnd: number;
  transcript: string;
  maxLength?: number;
}): InsertTextResult {
  const { baseText } = input;
  const maxLength = input.maxLength;
  const rawInsertPos = Math.max(input.cursorStart, input.cursorEnd);
  const insertPos = Math.max(0, Math.min(baseText.length, rawInsertPos));
  const cleanedTranscript = input.transcript.trim();

  if (!cleanedTranscript) {
    return {
      text: baseText,
      caret: insertPos,
      inserted: "",
    };
  }

  const prefix = baseText.slice(0, insertPos);
  const suffix = baseText.slice(insertPos);
  const needsLeadingSpace = prefix.length > 0 && !/\s$/.test(prefix);
  const needsTrailingSpace = suffix.length > 0 && !/^\s/.test(suffix);

  let inserted = `${needsLeadingSpace ? " " : ""}${cleanedTranscript}${
    needsTrailingSpace ? " " : ""
  }`;

  if (typeof maxLength === "number" && maxLength >= 0) {
    const remaining = Math.max(0, maxLength - baseText.length);
    if (inserted.length > remaining) {
      inserted = inserted.slice(0, remaining);
    }
  }

  return {
    text: `${prefix}${inserted}${suffix}`,
    caret: prefix.length + inserted.length,
    inserted,
  };
}

export interface WebSpeechSessionCallbacks {
  onUpdate: (result: InsertTextResult, meta: { isFinal: boolean }) => void;
  onStart?: () => void;
  onEnd?: (finalText: string) => void;
  onError?: (errorKind: SpeechErrorKind, rawError: string) => void;
}

export interface WebSpeechSessionController {
  start: () => boolean;
  stop: () => void;
  abort: () => void;
  isActive: () => boolean;
}

/**
 * Mengelola satu sesi Web Speech API dengan penyisipan sementara dan final
 * tepat di posisi kursor tanpa menghapus teks yang sudah ada.
 */
export function createWebSpeechSession(input: {
  RecognitionCtor: SpeechRecognitionConstructor;
  lang: string;
  baseText: string;
  cursorStart: number;
  cursorEnd: number;
  maxLength?: number;
  callbacks: WebSpeechSessionCallbacks;
}): WebSpeechSessionController {
  const { RecognitionCtor, baseText, cursorStart, cursorEnd, maxLength, callbacks } =
    input;

  let recognition: SpeechRecognitionLike | null = null;
  let active = false;
  let settled = false;
  let latestFinalTranscript = "";
  let committedResult: InsertTextResult = {
    text: baseText,
    caret: Math.max(0, Math.min(baseText.length, Math.max(cursorStart, cursorEnd))),
    inserted: "",
  };

  const finalize = () => {
    if (settled) {
      return;
    }
    settled = true;
    active = false;
    recognition = null;
    // Pastikan teks sementara yang belum final tidak tertinggal setelah sesi berakhir.
    callbacks.onUpdate(committedResult, { isFinal: true });
    callbacks.onEnd?.(committedResult.text);
  };

  return {
    start() {
      if (active || settled) {
        return false;
      }

      const instance = new RecognitionCtor();
      instance.lang = input.lang.trim() || "id-ID";
      instance.continuous = true;
      instance.interimResults = true;
      recognition = instance;
      active = true;

      instance.onstart = () => {
        callbacks.onStart?.();
      };

      instance.onresult = (event) => {
        const finalParts: string[] = [];
        const interimParts: string[] = [];

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (!result) {
            continue;
          }
          const alt = result[0];
          const chunk = alt?.transcript?.trim() ?? "";
          if (!chunk) {
            continue;
          }
          if (result.isFinal) {
            finalParts.push(chunk);
          } else {
            interimParts.push(chunk);
          }
        }

        const nextFinal = finalParts.join(" ").trim();
        const nextInterim = interimParts.join(" ").trim();
        latestFinalTranscript = nextFinal;

        committedResult = insertTranscriptAtCursor({
          baseText,
          cursorStart,
          cursorEnd,
          transcript: latestFinalTranscript,
          maxLength,
        });

        const combinedTranscript = [nextFinal, nextInterim]
          .filter((part) => part.length > 0)
          .join(" ");

        const displayResult = insertTranscriptAtCursor({
          baseText,
          cursorStart,
          cursorEnd,
          transcript: combinedTranscript,
          maxLength,
        });

        callbacks.onUpdate(displayResult, { isFinal: nextInterim.length === 0 });
      };

      instance.onerror = (event) => {
        const kind = normalizeSpeechError(event.error);
        callbacks.onError?.(kind, event.error);
        if (
          kind === "permission-denied" ||
          kind === "audio-capture" ||
          kind === "network"
        ) {
          active = false;
        }
      };

      instance.onend = () => {
        finalize();
      };

      try {
        instance.start();
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : "start-failed";
        active = false;
        settled = true;
        recognition = null;
        callbacks.onError?.(
          /not-allowed|permission/i.test(message)
            ? "permission-denied"
            : "unknown",
          message
        );
        return false;
      }
    },

    stop() {
      if (!recognition) {
        finalize();
        return;
      }
      const instance = recognition;
      try {
        instance.stop();
      } catch {
        finalize();
      }
    },

    abort() {
      if (!recognition) {
        settled = true;
        active = false;
        return;
      }
      const instance = recognition;
      recognition = null;
      active = false;
      settled = true;
      try {
        instance.abort();
      } catch {
        // Abaikan error saat membatalkan sesi yang sudah berhenti.
      }
    },

    isActive() {
      return active;
    },
  };
}

export function isRecordingSizeAllowed(sizeBytes: number): boolean {
  return (
    Number.isFinite(sizeBytes) &&
    sizeBytes > 0 &&
    sizeBytes <= VOICE_LIMITS.maxAudioBytes
  );
}
