import sharp from "sharp";
import { ATTACHMENT_LIMITS } from "@/types/attachments";
import { AttachmentProcessError } from "./errors";

export interface ProcessedImageResult {
  buffer: Buffer;
  mime: "image/webp";
  extension: ".webp";
  width: number;
  height: number;
  sizeBytes: number;
  tokenEstimate: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const RIFF_SIGNATURE = Buffer.from("RIFF", "ascii");
const WEBP_SIGNATURE = Buffer.from("WEBP", "ascii");
const GIF87A_SIGNATURE = Buffer.from("GIF87a", "ascii");
const GIF89A_SIGNATURE = Buffer.from("GIF89a", "ascii");

export function detectImageMimeByMagicBytes(
  buffer: Buffer
): "image/png" | "image/jpeg" | "image/webp" | "image/gif" | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer.subarray(0, 3).equals(JPEG_SIGNATURE)) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).equals(RIFF_SIGNATURE) &&
    buffer.subarray(8, 12).equals(WEBP_SIGNATURE)
  ) {
    return "image/webp";
  }
  if (
    buffer.length >= 6 &&
    (buffer.subarray(0, 6).equals(GIF87A_SIGNATURE) ||
      buffer.subarray(0, 6).equals(GIF89A_SIGNATURE))
  ) {
    return "image/gif";
  }
  return null;
}

/**
 * Perkiraan token gambar berbasis ubin 512px (mengikuti rumus standar vision LLM)
 * sehingga tetap informatif meski gateway berbeda.
 */
export function estimateImageTokens(width: number, height: number): number {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

  let scaledW = safeW;
  let scaledH = safeH;

  const maxSide = Math.max(scaledW, scaledH);
  if (maxSide > 2048) {
    const ratio = 2048 / maxSide;
    scaledW = Math.round(scaledW * ratio);
    scaledH = Math.round(scaledH * ratio);
  }

  const minSide = Math.min(scaledW, scaledH);
  if (minSide > 768) {
    const ratio = 768 / minSide;
    scaledW = Math.round(scaledW * ratio);
    scaledH = Math.round(scaledH * ratio);
  }

  const tilesX = Math.max(1, Math.ceil(scaledW / 512));
  const tilesY = Math.max(1, Math.ceil(scaledH / 512));
  return 85 + 170 * tilesX * tilesY;
}

export async function compressImage(input: Buffer): Promise<ProcessedImageResult> {
  if (input.byteLength === 0) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Berkas gambar kosong.",
      422
    );
  }

  if (input.byteLength > ATTACHMENT_LIMITS.maxImageBytes) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Ukuran gambar maksimal 20 MB.",
      422
    );
  }

  const detectedMime = detectImageMimeByMagicBytes(input);
  if (!detectedMime) {
    throw new AttachmentProcessError(
      "UNSUPPORTED_MEDIA",
      "Format gambar tidak didukung. Gunakan PNG, JPG, WebP, atau GIF.",
      415
    );
  }

  try {
    // `.rotate()` menerapkan orientasi EXIF lalu sharp membuang seluruh metadata EXIF secara default.
    const { data, info } = await sharp(input, {
      limitInputPixels: 100_000_000,
    })
      .rotate()
      .resize({
        width: ATTACHMENT_LIMITS.maxImageDimension,
        height: ATTACHMENT_LIMITS.maxImageDimension,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: ATTACHMENT_LIMITS.webpQuality })
      .toBuffer({ resolveWithObject: true });

    const width = info.width;
    const height = info.height;

    return {
      buffer: data,
      mime: "image/webp",
      extension: ".webp",
      width,
      height,
      sizeBytes: data.byteLength,
      tokenEstimate: estimateImageTokens(width, height),
    };
  } catch (error) {
    if (error instanceof AttachmentProcessError) {
      throw error;
    }
    throw new AttachmentProcessError(
      "UNSUPPORTED_MEDIA",
      "Berkas gambar rusak atau tidak dapat diproses.",
      415
    );
  }
}

export async function generateImageThumbnail(input: Buffer): Promise<Buffer> {
  return sharp(input, { limitInputPixels: 100_000_000 })
    .rotate()
    .resize({
      width: ATTACHMENT_LIMITS.thumbSize,
      height: ATTACHMENT_LIMITS.thumbSize,
      fit: "cover",
      position: "center",
    })
    .webp({ quality: 80 })
    .toBuffer();
}
