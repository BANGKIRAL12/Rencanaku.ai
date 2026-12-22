export const VOICE_LIMITS = {
  maxRecordingSeconds: 120,
  maxRecordingMs: 120 * 1000,
  maxAudioBytes: 25 * 1024 * 1024,
  maxMultipartOverheadBytes: 256 * 1024,
  transcribeTimeoutMs: 60 * 1000,
} as const;

export type VoiceInputMode = "web-speech" | "gateway" | "disabled";

export type VoiceDisabledReason = "insecure-context" | "unsupported";

export type VoiceButtonState = "idle" | "recording" | "transcribing";

export interface VoiceCapabilities {
  isSecureContext: boolean;
  hasSpeechRecognition: boolean;
  hasMediaRecorder: boolean;
  hasGetUserMedia: boolean;
}

export interface VoiceModeResolution {
  mode: VoiceInputMode;
  disabledReason: VoiceDisabledReason | null;
}

export interface TranscribeResponse {
  text: string;
}
