import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { formatFileSize, formatTokenEstimate } from "@/lib/format";
import {
  compressImage,
  detectImageMimeByMagicBytes,
  estimateImageTokens,
} from "@/server/files/compress";
import { AttachmentProcessError } from "@/server/files/errors";
import {
  convertHtmlToMarkdown,
  decodeStrictUtf8,
  estimateTextTokens,
  truncateExtractedText,
} from "@/server/files/extract";
import {
  classifyUploadedFile,
  sanitizeDisplayFilename,
} from "@/server/files/process";
import {
  resolveAttachmentDiskPath,
  resolveProjectUploadsFolder,
} from "@/server/files/storage";
import { ATTACHMENT_LIMITS } from "@/types/attachments";
import sharp from "sharp";

describe("unit pemrosesan berkas lampiran", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("memotong teks ekstraksi di atas 200.000 karakter dan menandai truncated", () => {
    const exact = "a".repeat(ATTACHMENT_LIMITS.maxExtractedChars);
    const exactResult = truncateExtractedText(exact);
    expect(exactResult.truncated).toBe(false);
    expect(exactResult.text.length).toBe(ATTACHMENT_LIMITS.maxExtractedChars);

    const over = "b".repeat(ATTACHMENT_LIMITS.maxExtractedChars + 500);
    const overResult = truncateExtractedText(over);
    expect(overResult.truncated).toBe(true);
    expect(overResult.text.length).toBe(ATTACHMENT_LIMITS.maxExtractedChars);
  });

  it("menolak berkas non-UTF-8 dan byte biner dengan pesan encoding", () => {
    expect(decodeStrictUtf8(Buffer.from("Halo dunia UTF-8 🚀", "utf8"))).toBe(
      "Halo dunia UTF-8 🚀"
    );

    const withBom = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from("Dengan BOM", "utf8"),
    ]);
    expect(decodeStrictUtf8(withBom)).toBe("Dengan BOM");

    const invalidUtf8 = Buffer.from([0x80, 0x81, 0xff, 0xfe]);
    expect(() => decodeStrictUtf8(invalidUtf8)).toThrow(AttachmentProcessError);
    try {
      decodeStrictUtf8(invalidUtf8);
    } catch (error) {
      expect(error).toBeInstanceOf(AttachmentProcessError);
      expect((error as AttachmentProcessError).status).toBe(422);
      expect((error as AttachmentProcessError).message.toLowerCase()).toContain(
        "utf-8"
      );
    }

    const withNullByte = Buffer.from([0x41, 0x00, 0x42]);
    expect(() => decodeStrictUtf8(withNullByte)).toThrow(AttachmentProcessError);
  });

  it("mengonversi HTML ke markdown tanpa script, style, noscript, iframe, atau komentar", () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Judul Rahasia</title>
          <style>body { color: red; }</style>
          <script>alert('xss')</script>
        </head>
        <body>
          <!-- komentar internal -->
          <h1>Rencana Produk</h1>
          <p>Isi <strong>utama</strong> halaman.</p>
          <noscript>Aktifkan JS</noscript>
          <iframe src="https://evil.example">frame text</iframe>
          <script>console.log('jangan muncul')</script>
          <style>.hidden { display: none; }</style>
          <ul><li>Fitur satu</li><li>Fitur dua</li></ul>
        </body>
      </html>
    `;
    const md = convertHtmlToMarkdown(html);
    expect(md).toContain("# Rencana Produk");
    expect(md).toContain("**utama**");
    expect(md).toContain("Fitur satu");
    expect(md).not.toContain("alert('xss')");
    expect(md).not.toContain("jangan muncul");
    expect(md).not.toContain("color: red");
    expect(md).not.toContain("display: none");
    expect(md).not.toContain("Aktifkan JS");
    expect(md).not.toContain("komentar internal");
    expect(md).not.toContain("Judul Rahasia");
  });

  it("menghitung perkiraan token teks dan gambar", () => {
    expect(estimateTextTokens("")).toBe(0);
    expect(estimateTextTokens("Bangun aplikasi pencatat keuangan keluarga")).toBeGreaterThan(0);

    expect(estimateImageTokens(500, 500)).toBe(255);
    expect(estimateImageTokens(1600, 900)).toBeGreaterThan(255);
  });

  it("membersihkan nama berkas tampilan dan mengklasifikasikan tipe yang didukung", () => {
    expect(sanitizeDisplayFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeDisplayFilename("C:\\Users\\a\\foto\u0000.png")).toBe("foto.png");
    expect(sanitizeDisplayFilename("..")).toBe("lampiran");

    const veryLong = `${"a".repeat(300)}.md`;
    const sanitizedLong = sanitizeDisplayFilename(veryLong);
    expect(sanitizedLong.length).toBe(ATTACHMENT_LIMITS.maxFilenameLength);
    expect(sanitizedLong.endsWith(".md")).toBe(true);

    expect(classifyUploadedFile("shot.png", "image/png")).toEqual({
      kind: "image",
      extension: ".png",
    });
    expect(classifyUploadedFile("spec.PDF", "application/pdf")).toEqual({
      kind: "document",
      extension: ".pdf",
    });
    expect(classifyUploadedFile("noext", "image/webp")).toEqual({
      kind: "image",
      extension: ".webp",
    });

    expect(() => classifyUploadedFile("malware.exe", "application/octet-stream")).toThrow(
      AttachmentProcessError
    );
    expect(() => classifyUploadedFile("vector.svg", "image/svg+xml")).toThrow(
      AttachmentProcessError
    );
  });

  it("mendeteksi magic bytes gambar, mengecilkan ke maks 1600px WebP tanpa EXIF", async () => {
    const rawPng = await sharp({
      create: {
        width: 2200,
        height: 1100,
        channels: 3,
        background: { r: 20, g: 120, b: 80 },
      },
    })
      .jpeg({ quality: 95 })
      .withMetadata({ exif: { IFD0: { Copyright: "Rahasia EXIF" } } })
      .toBuffer();

    expect(detectImageMimeByMagicBytes(rawPng)).toBe("image/jpeg");

    const processed = await compressImage(rawPng);
    expect(processed.mime).toBe("image/webp");
    expect(processed.extension).toBe(".webp");
    expect(processed.width).toBe(1600);
    expect(processed.height).toBe(800);

    const meta = await sharp(processed.buffer).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
  });

  it("menjaga batas path traversal untuk berkas lampiran", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-files-unit-"));
    tempDirs.push(dir);

    expect(resolveProjectUploadsFolder("_draft", dir)).toBeNull();
    expect(resolveProjectUploadsFolder("../outside", dir)).toBeNull();
    expect(resolveAttachmentDiskPath("uploads/_draft/abc.webp", dir)).toBe(
      path.resolve(dir, "uploads", "_draft", "abc.webp")
    );
    expect(resolveAttachmentDiskPath("uploads/../../secret", dir)).toBeNull();
    expect(resolveAttachmentDiskPath("/etc/passwd", dir)).toBeNull();
    expect(resolveAttachmentDiskPath("other/file.txt", dir)).toBeNull();
  });

  it("memformat ukuran berkas dan perkiraan token", () => {
    expect(formatFileSize(500)).toBe("500 B");
    expect(formatFileSize(2048)).toBe("2,0 KB");
    expect(formatFileSize(512 * 1024)).toBe("512 KB");
    expect(formatFileSize(8.2 * 1024 * 1024)).toBe("8,2 MB");
    expect(formatTokenEstimate(1250)).toContain("1.250");
  });
});
