import { STRINGS } from "@/lib/strings";
import {
  ALLOWED_VIDEO_EXTENSIONS,
  ALLOWED_VIDEO_MIMES,
  ATTACHMENT_LIMITS,
} from "@/types/attachments";

export type VideoFrameErrorCode =
  | "UNSUPPORTED_CODEC"
  | "INVALID_VIDEO"
  | "ABORTED"
  | "CANVAS_ERROR";

export class VideoFrameError extends Error {
  readonly code: VideoFrameErrorCode;

  constructor(code: VideoFrameErrorCode, message: string) {
    super(message);
    this.name = "VideoFrameError";
    this.code = code;
  }
}

export interface ExtractedVideoFrame {
  index: number;
  total: number;
  timestampSeconds: number;
  timestampFormatted: string;
  label: string;
  file: File;
  width: number;
  height: number;
}

export interface VideoFrameProgress {
  current: number;
  total: number;
  label: string;
  timestampSeconds: number;
  phase: "extracting" | "uploading";
}

export interface ExtractVideoFramesOptions {
  file: File;
  count: number;
  signal: AbortSignal;
  onProgress?: (progress: VideoFrameProgress) => void;
  onFrame?: (frame: ExtractedVideoFrame) => Promise<void> | void;
  timeoutMs?: number;
}

const DEFAULT_MEDIA_TIMEOUT_MS = 15_000;
const VIDEO_EXT_SET = new Set<string>(ALLOWED_VIDEO_EXTENSIONS);
const VIDEO_MIME_SET = new Set<string>(ALLOWED_VIDEO_MIMES);

export function isValidFrameCount(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= ATTACHMENT_LIMITS.minFramesPerVideo &&
    value <= ATTACHMENT_LIMITS.maxFramesPerVideo
  );
}

export function clampFrameCount(value: number): number {
  if (!Number.isFinite(value)) {
    return ATTACHMENT_LIMITS.defaultFramesPerVideo;
  }
  const rounded = Math.round(value);
  if (rounded < ATTACHMENT_LIMITS.minFramesPerVideo) {
    return ATTACHMENT_LIMITS.minFramesPerVideo;
  }
  if (rounded > ATTACHMENT_LIMITS.maxFramesPerVideo) {
    return ATTACHMENT_LIMITS.maxFramesPerVideo;
  }
  return rounded;
}

export function isVideoFile(file: { name: string; type: string }): boolean {
  const mime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.startsWith("video/")) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  const dotIndex = lowerName.lastIndexOf(".");
  if (dotIndex === -1) {
    return false;
  }
  return VIDEO_EXT_SET.has(lowerName.slice(dotIndex));
}

export function isSupportedVideoContainer(file: {
  name: string;
  type: string;
}): boolean {
  const mime = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  const lowerName = file.name.toLowerCase();
  const dotIndex = lowerName.lastIndexOf(".");
  const ext = dotIndex === -1 ? "" : lowerName.slice(dotIndex);
  if (ext) {
    return VIDEO_EXT_SET.has(ext);
  }
  return VIDEO_MIME_SET.has(mime);
}

/**
 * Menghitung N timestamp berjarak merata dengan sampling titik tengah setiap segmen
 * agar frame awal/akhir hitam (fade-in/fade-out) terhindar.
 */
export function computeFrameTimestamps(
  durationSeconds: number,
  count: number
): number[] {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    throw new VideoFrameError(
      "INVALID_VIDEO",
      STRINGS.videoFrames.invalidDurationError
    );
  }

  const safeCount = clampFrameCount(count);
  const maxSeekable =
    durationSeconds > 0.1 ? durationSeconds - 0.05 : durationSeconds;
  const timestamps: number[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    const raw = ((i + 0.5) / safeCount) * durationSeconds;
    const clamped = Math.max(0, Math.min(raw, maxSeekable));
    timestamps.push(Math.round(clamped * 1000) / 1000);
  }

  return timestamps;
}

export function formatTimestampMmSs(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "00:00";
  }
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const secs = wholeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatFrameLabel(
  index1Based: number,
  total: number,
  timestampSeconds: number
): string {
  const safeTotal = Math.max(1, Math.round(total));
  const safeIndex = Math.max(1, Math.min(Math.round(index1Based), safeTotal));
  const timestamp = formatTimestampMmSs(timestampSeconds);
  return STRINGS.videoFrames.frameLabel(safeIndex, safeTotal, timestamp);
}

export function computeScaledFrameSize(
  width: number,
  height: number,
  maxSide: number = ATTACHMENT_LIMITS.maxFrameDimension
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longest = Math.max(safeW, safeH);

  if (longest <= maxSide) {
    return { width: safeW, height: safeH };
  }

  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

export function buildFrameFilename(
  videoFilename: string,
  index1Based: number,
  total: number
): string {
  const base = videoFilename.replace(/\.[^.]+$/, "");
  const cleanedStem = base
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const stem = cleanedStem || "rekaman-layar";
  const padWidth = Math.max(2, String(Math.max(1, total)).length);
  const paddedIndex = String(Math.max(1, index1Based)).padStart(padWidth, "0");
  return `${stem}-frame-${paddedIndex}.jpg`;
}

export function countLogicalAttachmentSlots(
  items: ReadonlyArray<{ frameGroup?: string | null; status?: string }>
): number {
  let slots = 0;
  const seenGroups = new Set<string>();

  for (const item of items) {
    if (item.status === "error") {
      continue;
    }
    const group = item.frameGroup?.trim();
    if (group) {
      if (!seenGroups.has(group)) {
        seenGroups.add(group);
        slots += 1;
      }
    } else {
      slots += 1;
    }
  }

  return slots;
}

function createAbortError(): VideoFrameError {
  return new VideoFrameError("ABORTED", STRINGS.videoFrames.cancelledToast);
}

function waitForVideoMetadata(
  video: HTMLVideoElement,
  signal: AbortSignal,
  timeoutMs: number
): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }

  if (video.readyState >= 1) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadedmetadata", handleLoaded);
      video.removeEventListener("error", handleError);
      signal.removeEventListener("abort", handleAbort);
    };

    const fail = (error: VideoFrameError) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };

    const handleLoaded = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    const handleError = () => {
      fail(
        new VideoFrameError(
          "UNSUPPORTED_CODEC",
          STRINGS.videoFrames.unsupportedCodecError
        )
      );
    };

    const handleAbort = () => {
      fail(createAbortError());
    };

    const timer = window.setTimeout(() => {
      fail(
        new VideoFrameError(
          "UNSUPPORTED_CODEC",
          STRINGS.videoFrames.unsupportedCodecError
        )
      );
    }, timeoutMs);

    video.addEventListener("loadedmetadata", handleLoaded, { once: true });
    video.addEventListener("error", handleError, { once: true });
    signal.addEventListener("abort", handleAbort, { once: true });
  });
}

function seekVideoTo(
  video: HTMLVideoElement,
  targetTime: number,
  signal: AbortSignal,
  timeoutMs: number
): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("error", handleError);
      signal.removeEventListener("abort", handleAbort);
    };

    const fail = (error: VideoFrameError) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(error);
    };

    const handleSeeked = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve();
    };

    const handleError = () => {
      fail(
        new VideoFrameError(
          "UNSUPPORTED_CODEC",
          STRINGS.videoFrames.unsupportedCodecError
        )
      );
    };

    const handleAbort = () => {
      fail(createAbortError());
    };

    const timer = window.setTimeout(() => {
      fail(
        new VideoFrameError(
          "UNSUPPORTED_CODEC",
          STRINGS.videoFrames.unsupportedCodecError
        )
      );
    }, timeoutMs);

    video.addEventListener("seeked", handleSeeked, { once: true });
    video.addEventListener("error", handleError, { once: true });
    signal.addEventListener("abort", handleAbort, { once: true });

    try {
      const needsSeek = Math.abs(video.currentTime - targetTime) > 0.001;
      if (!needsSeek && video.readyState >= 2) {
        handleSeeked();
        return;
      }
      video.currentTime = targetTime;
    } catch {
      handleError();
    }
  });
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(
            new VideoFrameError(
              "CANVAS_ERROR",
              STRINGS.videoFrames.canvasError
            )
          );
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality
    );
  });
}

/**
 * Mengekstrak N frame berjarak merata dari berkas video langsung di browser
 * menggunakan elemen `<video>` dan `<canvas>`. Video asli tidak pernah dikirim.
 */
export async function extractVideoFrames(
  options: ExtractVideoFramesOptions
): Promise<ExtractedVideoFrame[]> {
  const {
    file,
    count,
    signal,
    onProgress,
    onFrame,
    timeoutMs = DEFAULT_MEDIA_TIMEOUT_MS,
  } = options;

  if (signal.aborted) {
    throw createAbortError();
  }

  if (!isSupportedVideoContainer(file)) {
    throw new VideoFrameError(
      "UNSUPPORTED_CODEC",
      STRINGS.videoFrames.unsupportedCodecError
    );
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = objectUrl;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
    throw new VideoFrameError("CANVAS_ERROR", STRINGS.videoFrames.canvasError);
  }

  const frames: ExtractedVideoFrame[] = [];

  try {
    await waitForVideoMetadata(video, signal, timeoutMs);

    if (video.videoWidth <= 0 || video.videoHeight <= 0) {
      throw new VideoFrameError(
        "UNSUPPORTED_CODEC",
        STRINGS.videoFrames.unsupportedCodecError
      );
    }

    const timestamps = computeFrameTimestamps(video.duration, count);
    const total = timestamps.length;
    const targetSize = computeScaledFrameSize(
      video.videoWidth,
      video.videoHeight,
      ATTACHMENT_LIMITS.maxFrameDimension
    );

    canvas.width = targetSize.width;
    canvas.height = targetSize.height;

    for (let i = 0; i < total; i += 1) {
      if (signal.aborted) {
        throw createAbortError();
      }

      const timestampSeconds = timestamps[i] ?? 0;
      const index1Based = i + 1;
      const timestampFormatted = formatTimestampMmSs(timestampSeconds);
      const label = formatFrameLabel(index1Based, total, timestampSeconds);

      onProgress?.({
        current: index1Based,
        total,
        label,
        timestampSeconds,
        phase: "extracting",
      });

      await seekVideoTo(video, timestampSeconds, signal, timeoutMs);

      if (signal.aborted) {
        throw createAbortError();
      }

      context.drawImage(video, 0, 0, targetSize.width, targetSize.height);
      const blob = await canvasToJpegBlob(
        canvas,
        ATTACHMENT_LIMITS.frameJpegQuality
      );

      if (signal.aborted) {
        throw createAbortError();
      }

      const frameFile = new File(
        [blob],
        buildFrameFilename(file.name, index1Based, total),
        { type: "image/jpeg" }
      );

      const frame: ExtractedVideoFrame = {
        index: index1Based,
        total,
        timestampSeconds,
        timestampFormatted,
        label,
        file: frameFile,
        width: targetSize.width,
        height: targetSize.height,
      };

      if (onFrame) {
        onProgress?.({
          current: index1Based,
          total,
          label,
          timestampSeconds,
          phase: "uploading",
        });
        await onFrame(frame);
      }

      frames.push(frame);
    }

    return frames;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}
