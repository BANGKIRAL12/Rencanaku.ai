import path from "node:path";
import {
  ALLOWED_DOCUMENT_EXTENSIONS,
  ALLOWED_IMAGE_EXTENSIONS,
  ATTACHMENT_LIMITS,
  type AttachmentKind,
} from "@/types/attachments";
import { compressImage } from "./compress";
import { AttachmentProcessError } from "./errors";
import { extractDocument } from "./extract";

const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/g;
const IMAGE_EXT_SET = new Set<string>(ALLOWED_IMAGE_EXTENSIONS);
const DOCUMENT_EXT_SET = new Set<string>(ALLOWED_DOCUMENT_EXTENSIONS);

const MIME_TO_FALLBACK_EXT: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "application/pdf": ".pdf",
  "text/html": ".html",
  "text/markdown": ".md",
  "text/plain": ".txt",
  "application/json": ".json",
  "text/csv": ".csv",
};

export interface ProcessedUploadResult {
  kind: AttachmentKind;
  filename: string;
  buffer: Buffer;
  mime: string;
  extension: string;
  sizeBytes: number;
  extractedText: string | null;
  truncated: boolean;
  tokenEstimate: number;
}

export function sanitizeDisplayFilename(rawName: string): string {
  const base = path.basename(rawName.replaceAll("\\", "/"));
  const cleaned = base.replace(CONTROL_CHARS_PATTERN, "").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "lampiran";
  }
  if (cleaned.length <= ATTACHMENT_LIMITS.maxFilenameLength) {
    return cleaned;
  }
  const ext = path.extname(cleaned);
  const stem = cleaned.slice(0, ATTACHMENT_LIMITS.maxFilenameLength - ext.length);
  return `${stem}${ext}`;
}

export function classifyUploadedFile(
  filename: string,
  mimeType: string
): { kind: "image" | "document"; extension: string } {
  const ext = path.extname(filename).toLowerCase();
  const normalizedMime = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";

  if (ext) {
    if (IMAGE_EXT_SET.has(ext)) {
      return { kind: "image", extension: ext };
    }
    if (DOCUMENT_EXT_SET.has(ext)) {
      return { kind: "document", extension: ext };
    }
    throw new AttachmentProcessError(
      "UNSUPPORTED_MEDIA",
      "Tipe berkas tidak didukung. Gunakan gambar (PNG, JPG, WebP, GIF) atau dokumen (md, txt, html, pdf, json, csv).",
      415
    );
  }

  const fallbackExt = MIME_TO_FALLBACK_EXT[normalizedMime];
  if (fallbackExt) {
    if (IMAGE_EXT_SET.has(fallbackExt)) {
      return { kind: "image", extension: fallbackExt };
    }
    if (DOCUMENT_EXT_SET.has(fallbackExt)) {
      return { kind: "document", extension: fallbackExt };
    }
  }

  throw new AttachmentProcessError(
    "UNSUPPORTED_MEDIA",
    "Tipe berkas tidak didukung. Gunakan gambar (PNG, JPG, WebP, GIF) atau dokumen (md, txt, html, pdf, json, csv).",
    415
  );
}

export async function processUploadedFile(input: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  frameGroup?: string | null;
  frameLabel?: string | null;
  canAcceptImages?: boolean;
}): Promise<ProcessedUploadResult> {
  const safeFilename = sanitizeDisplayFilename(input.filename);
  const classified = classifyUploadedFile(safeFilename, input.mimeType);

  if (classified.kind === "image") {
    if (input.canAcceptImages === false) {
      throw new AttachmentProcessError(
        "MODEL_UNSUPPORTED_INPUT",
        "Model ini hanya mendukung teks.",
        422
      );
    }

    const compressed = await compressImage(input.buffer);
    const kind: AttachmentKind = input.frameGroup ? "frame" : "image";
    return {
      kind,
      filename: safeFilename,
      buffer: compressed.buffer,
      mime: compressed.mime,
      extension: compressed.extension,
      sizeBytes: compressed.sizeBytes,
      extractedText: null,
      truncated: false,
      tokenEstimate: compressed.tokenEstimate,
    };
  }

  const extracted = await extractDocument(input.buffer, classified.extension);
  return {
    kind: "document",
    filename: safeFilename,
    buffer: extracted.buffer,
    mime: extracted.mime,
    extension: extracted.extension,
    sizeBytes: extracted.sizeBytes,
    extractedText: extracted.extractedText,
    truncated: extracted.truncated,
    tokenEstimate: extracted.tokenEstimate,
  };
}
