import { countTokens } from "gpt-tokenizer";
import TurndownService from "turndown";
import { extractText } from "unpdf";
import { ATTACHMENT_LIMITS } from "@/types/attachments";
import { AttachmentProcessError } from "./errors";

const PDF_MAGIC = Buffer.from("%PDF-", "ascii");
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export interface ExtractedDocumentResult {
  buffer: Buffer;
  mime: string;
  extension: string;
  sizeBytes: number;
  extractedText: string;
  truncated: boolean;
  tokenEstimate: number;
}

export function estimateTextTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return countTokens(text);
}

export function truncateExtractedText(
  text: string,
  maxChars: number = ATTACHMENT_LIMITS.maxExtractedChars
): { text: string; truncated: boolean } {
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  return {
    text: text.slice(0, maxChars),
    truncated: true,
  };
}

export function decodeStrictUtf8(buffer: Buffer): string {
  if (buffer.includes(0x00)) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Berkas tidak menggunakan encoding UTF-8 (ditemukan byte biner). Simpan ulang sebagai UTF-8 lalu unggah kembali.",
      422
    );
  }

  try {
    return UTF8_DECODER.decode(buffer);
  } catch {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Berkas tidak menggunakan encoding UTF-8. Simpan ulang sebagai UTF-8 lalu unggah kembali.",
      422
    );
  }
}

export function hasPdfMagicBytes(buffer: Buffer): boolean {
  const headerSlice = buffer.subarray(0, 1024);
  return headerSlice.includes(PDF_MAGIC);
}

function createHtmlTurndown(): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
  });
  service.remove([
    "script",
    "style",
    "noscript",
    "head",
    "iframe",
    "object",
    "embed",
    "template",
  ]);
  return service;
}

export function convertHtmlToMarkdown(html: string): string {
  // Bersihkan blok non-konten (termasuk head/title/script/style/svg) sebelum diparse.
  const sanitized = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head\b[\s\S]*?<\/head\s*>/gi, "")
    .replace(/<title\b[\s\S]*?<\/title\s*>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/gi, "")
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, "");

  const service = createHtmlTurndown();
  const markdown = service.turndown(sanitized);
  return markdown.replace(/\n{3,}/g, "\n\n").trim();
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  if (!hasPdfMagicBytes(buffer)) {
    throw new AttachmentProcessError(
      "UNSUPPORTED_MEDIA",
      "Isi berkas tidak sesuai dengan format PDF yang valid.",
      415
    );
  }

  let extracted: string;
  try {
    const result = await extractText(new Uint8Array(buffer), {
      mergePages: true,
    });
    extracted = result.text.trim();
  } catch {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Berkas PDF rusak atau tidak dapat dibaca. Coba simpan ulang PDF atau unggah halaman sebagai gambar.",
      422
    );
  }

  if (extracted.replace(/\s+/g, "").length === 0) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "PDF ini tidak mengandung teks (kemungkinan hasil pindai). Unggah halaman sebagai gambar.",
      422
    );
  }

  return extracted;
}

function resolveDocumentMime(extension: string): string {
  switch (extension) {
    case ".pdf":
      return "application/pdf";
    case ".html":
    case ".htm":
      return "text/html";
    case ".md":
    case ".markdown":
      return "text/markdown";
    case ".json":
      return "application/json";
    case ".csv":
      return "text/csv";
    default:
      return "text/plain";
  }
}

export async function extractDocument(
  input: Buffer,
  extension: string
): Promise<ExtractedDocumentResult> {
  if (input.byteLength === 0) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Berkas dokumen kosong.",
      422
    );
  }

  if (input.byteLength > ATTACHMENT_LIMITS.maxDocumentBytes) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Ukuran dokumen maksimal 25 MB.",
      422
    );
  }

  const normalizedExt = extension.toLowerCase();
  let rawText = "";

  if (normalizedExt === ".pdf") {
    rawText = await extractPdfText(input);
  } else if (normalizedExt === ".html" || normalizedExt === ".htm") {
    const html = decodeStrictUtf8(input);
    rawText = convertHtmlToMarkdown(html);
  } else if (
    normalizedExt === ".md" ||
    normalizedExt === ".markdown" ||
    normalizedExt === ".txt" ||
    normalizedExt === ".json" ||
    normalizedExt === ".csv"
  ) {
    rawText = decodeStrictUtf8(input);
  } else {
    throw new AttachmentProcessError(
      "UNSUPPORTED_MEDIA",
      "Tipe dokumen tidak didukung. Gunakan md, txt, html, pdf, json, atau csv.",
      415
    );
  }

  const { text: extractedText, truncated } = truncateExtractedText(rawText);
  const tokenEstimate = estimateTextTokens(extractedText);

  return {
    buffer: input,
    mime: resolveDocumentMime(normalizedExt),
    extension: normalizedExt,
    sizeBytes: input.byteLength,
    extractedText,
    truncated,
    tokenEstimate,
  };
}
