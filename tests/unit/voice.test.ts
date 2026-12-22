import { describe, expect, it, vi } from "vitest";
import {
  audioFilenameForMimeType,
  createWebSpeechSession,
  detectVoiceCapabilities,
  extractSpeechLanguageTag,
  formatRecordingDuration,
  insertTranscriptAtCursor,
  isLocalhostHostname,
  isRecordingSizeAllowed,
  pickSupportedAudioMimeType,
  resolveVoiceInputMode,
  type SpeechRecognitionEventLike,
  type SpeechRecognitionErrorEventLike,
  type SpeechRecognitionLike,
  type SpeechRecognitionResultLike,
} from "@/lib/voice";
import { STRINGS } from "@/lib/strings";
import { VOICE_LIMITS } from "@/types/voice";

class FakeSpeechRecognition implements SpeechRecognitionLike {
  static latest: FakeSpeechRecognition | null = null;

  lang = "";
  continuous = false;
  interimResults = false;
  onstart: (() => void) | null = null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null = null;
  onend: (() => void) | null = null;
  stopped = false;
  aborted = false;

  constructor() {
    FakeSpeechRecognition.latest = this;
  }

  start() {
    this.onstart?.();
  }

  stop() {
    this.stopped = true;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
  }

  emitResults(items: Array<{ transcript: string; isFinal: boolean }>) {
    const results: SpeechRecognitionResultLike[] = items.map((item) => ({
      isFinal: item.isFinal,
      length: 1,
      0: { transcript: item.transcript },
    }));
    const list: Record<number, SpeechRecognitionResultLike> & { length: number } =
      { length: results.length };
    results.forEach((res, idx) => {
      list[idx] = res;
    });
    this.onresult?.({ resultIndex: 0, results: list });
  }

  emitError(error: string) {
    this.onerror?.({ error });
  }
}

describe("unit pemilihan mode suara (FR-13 & FR-14)", () => {
  it("memilih web-speech saat konteks aman dan API tersedia", () => {
    const capabilities = detectVoiceCapabilities({
      isSecureContext: true,
      location: { protocol: "https:", hostname: "app.example.ts.net" },
      SpeechRecognition: FakeSpeechRecognition,
      MediaRecorder: { isTypeSupported: () => true },
      navigator: { mediaDevices: { getUserMedia: vi.fn() } },
    });

    expect(resolveVoiceInputMode({ capabilities, transcriptionModel: "" })).toEqual({
      mode: "web-speech",
      disabledReason: null,
    });
  });

  it("mendukung webkitSpeechRecognition pada localhost", () => {
    const capabilities = detectVoiceCapabilities({
      location: { protocol: "http:", hostname: "localhost" },
      webkitSpeechRecognition: FakeSpeechRecognition,
    });

    expect(capabilities.isSecureContext).toBe(true);
    expect(capabilities.hasSpeechRecognition).toBe(true);
    expect(resolveVoiceInputMode({ capabilities, transcriptionModel: "" })).toEqual({
      mode: "web-speech",
      disabledReason: null,
    });
    expect(isLocalhostHostname("127.0.0.1")).toBe(true);
    expect(isLocalhostHostname("sub.localhost")).toBe(true);
    expect(isLocalhostHostname("192.168.1.10")).toBe(false);
  });

  it("beralih ke gateway di konteks tidak aman atau tanpa API bila model transkripsi diatur", () => {
    const insecureCaps = detectVoiceCapabilities({
      isSecureContext: false,
      location: { protocol: "http:", hostname: "192.168.1.50" },
      SpeechRecognition: FakeSpeechRecognition,
    });

    expect(insecureCaps.isSecureContext).toBe(false);
    expect(
      resolveVoiceInputMode({
        capabilities: insecureCaps,
        transcriptionModel: "whisper-1",
      })
    ).toEqual({
      mode: "gateway",
      disabledReason: null,
    });

    const unsupportedCaps = detectVoiceCapabilities({
      isSecureContext: true,
      location: { protocol: "https:", hostname: "app.example.ts.net" },
    });

    expect(
      resolveVoiceInputMode({
        capabilities: unsupportedCaps,
        transcriptionModel: "whisper-1",
      })
    ).toEqual({
      mode: "gateway",
      disabledReason: null,
    });
  });

  it("menonaktifkan tombol dengan alasan tooltip yang tepat tanpa keduanya", () => {
    const insecureCaps = detectVoiceCapabilities({
      isSecureContext: false,
      location: { protocol: "http:", hostname: "192.168.1.50" },
    });
    expect(
      resolveVoiceInputMode({
        capabilities: insecureCaps,
        transcriptionModel: "   ",
      })
    ).toEqual({
      mode: "disabled",
      disabledReason: "insecure-context",
    });
    expect(STRINGS.voice.insecureContextTooltip).toBe(
      "Butuh HTTPS atau localhost"
    );

    const unsupportedCaps = detectVoiceCapabilities({
      isSecureContext: true,
      location: { protocol: "https:", hostname: "app.example.ts.net" },
    });
    expect(
      resolveVoiceInputMode({
        capabilities: unsupportedCaps,
        transcriptionModel: "",
      })
    ).toEqual({
      mode: "disabled",
      disabledReason: "unsupported",
    });
    expect(STRINGS.voice.unsupportedBrowserTooltip).toBe(
      "Browser tidak mendukung"
    );
  });
});

describe("unit penyisipan transkrip dan sesi Web Speech tiruan", () => {
  it("menyisipkan transkrip sementara dan final di kursor tanpa menghapus teks yang ada", () => {
    const updates: Array<{ text: string; isFinal: boolean }> = [];
    const onEnd = vi.fn();

    const session = createWebSpeechSession({
      RecognitionCtor: FakeSpeechRecognition,
      lang: "id-ID",
      baseText: "Buat aplikasi toko online",
      cursorStart: 13,
      cursorEnd: 13,
      callbacks: {
        onUpdate: (res, meta) => {
          updates.push({ text: res.text, isFinal: meta.isFinal });
        },
        onEnd,
      },
    });

    expect(session.start()).toBe(true);
    const fake = FakeSpeechRecognition.latest!;
    expect(fake.lang).toBe("id-ID");
    expect(fake.continuous).toBe(true);
    expect(fake.interimResults).toBe(true);

    // Hasil sementara pertama
    fake.emitResults([{ transcript: "kas", isFinal: false }]);
    expect(updates.at(-1)).toEqual({
      text: "Buat aplikasi kas toko online",
      isFinal: false,
    });

    // Hasil sementara diperbarui menjadi final
    fake.emitResults([{ transcript: "kasir", isFinal: true }]);
    expect(updates.at(-1)).toEqual({
      text: "Buat aplikasi kasir toko online",
      isFinal: true,
    });

    // Hasil final kedua + interim belum selesai
    fake.emitResults([
      { transcript: "kasir", isFinal: true },
      { transcript: "modern", isFinal: true },
      { transcript: "sementara", isFinal: false },
    ]);
    expect(updates.at(-1)).toEqual({
      text: "Buat aplikasi kasir modern sementara toko online",
      isFinal: false,
    });

    // Saat berhenti, teks sementara dibuang dan teks final + teks asli tetap utuh
    session.stop();
    expect(fake.stopped).toBe(true);
    expect(updates.at(-1)).toEqual({
      text: "Buat aplikasi kasir modern toko online",
      isFinal: true,
    });
    expect(onEnd).toHaveBeenCalledWith(
      "Buat aplikasi kasir modern toko online"
    );
  });

  it("melaporkan error izin ditolak pada Web Speech tiruan", () => {
    const onError = vi.fn();
    const session = createWebSpeechSession({
      RecognitionCtor: FakeSpeechRecognition,
      lang: "en-US",
      baseText: "Hello",
      cursorStart: 5,
      cursorEnd: 5,
      callbacks: {
        onUpdate: vi.fn(),
        onError,
      },
    });

    session.start();
    FakeSpeechRecognition.latest?.emitError("not-allowed");
    expect(onError).toHaveBeenCalledWith("permission-denied", "not-allowed");
  });

  it("menjaga teks terseleksi tetap ada dan membatasi panjang sesuai maxLength", () => {
    const preserved = insertTranscriptAtCursor({
      baseText: "Halo dunia",
      cursorStart: 0,
      cursorEnd: 4,
      transcript: "baru",
    });
    expect(preserved.text).toBe("Halo baru dunia");

    const capped = insertTranscriptAtCursor({
      baseText: "12345678",
      cursorStart: 8,
      cursorEnd: 8,
      transcript: "abcdef",
      maxLength: 10,
    });
    expect(capped.text).toBe("12345678 a");
  });
});

describe("unit utilitas audio dan batas rekaman", () => {
  it("mengekstrak kode bahasa primer untuk endpoint transkripsi", () => {
    expect(extractSpeechLanguageTag("id-ID")).toBe("id");
    expect(extractSpeechLanguageTag("en-US")).toBe("en");
    expect(extractSpeechLanguageTag("jv")).toBe("jv");
    expect(extractSpeechLanguageTag("")).toBeNull();
  });

  it("memilih MIME type webm/opus bila didukung dan menamai berkas dengan benar", () => {
    expect(
      pickSupportedAudioMimeType((type) => type === "audio/webm;codecs=opus")
    ).toBe("audio/webm;codecs=opus");
    expect(pickSupportedAudioMimeType((type) => type === "audio/mp4")).toBe(
      "audio/mp4"
    );
    expect(audioFilenameForMimeType("audio/webm;codecs=opus")).toBe(
      "rekaman.webm"
    );
    expect(audioFilenameForMimeType("audio/ogg")).toBe("rekaman.ogg");
    expect(audioFilenameForMimeType("audio/mp4")).toBe("rekaman.m4a");
  });

  it("memformat durasi dan memeriksa batas ukuran 25 MB", () => {
    expect(formatRecordingDuration(0)).toBe("00:00");
    expect(formatRecordingDuration(65)).toBe("01:05");
    expect(formatRecordingDuration(120)).toBe("02:00");
    expect(isRecordingSizeAllowed(0)).toBe(false);
    expect(isRecordingSizeAllowed(1024)).toBe(true);
    expect(isRecordingSizeAllowed(VOICE_LIMITS.maxAudioBytes)).toBe(true);
    expect(isRecordingSizeAllowed(VOICE_LIMITS.maxAudioBytes + 1)).toBe(false);
  });
});
