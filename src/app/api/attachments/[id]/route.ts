import fs from "node:fs";
import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import {
  apiError,
  mergeSetCookieHeaders,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import {
  deleteAttachment,
  getAttachmentById,
  resolveAttachmentContentPath,
} from "@/server/db/attachments";
import { getDb } from "@/server/db/client";
import { generateImageThumbnail } from "@/server/files/compress";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function buildContentDisposition(filename: string): string {
  const asciiFallback = filename
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_")
    .slice(0, 120);
  const utf8Encoded = encodeURIComponent(filename);
  return `attachment; filename="${asciiFallback || "lampiran"}"; filename*=UTF-8''${utf8Encoded}`;
}

export async function GET(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: true,
  });

  if (!authResult.ok) {
    return authResult.response;
  }

  const { id } = await context.params;
  const isThumb = new URL(request.url).searchParams.get("thumb") === "1";

  try {
    const db = getDb();
    const record = getAttachmentById(db, id);
    if (!record) {
      const notFound = apiError("NOT_FOUND", "Lampiran tidak ditemukan.", 404);
      mergeSetCookieHeaders(responseHeaders, notFound);
      return notFound;
    }

    const diskPath = resolveAttachmentContentPath(record);
    if (!diskPath || !fs.existsSync(diskPath)) {
      const notFound = apiError(
        "NOT_FOUND",
        "Berkas lampiran tidak ditemukan.",
        404
      );
      mergeSetCookieHeaders(responseHeaders, notFound);
      return notFound;
    }

    const fileBuffer = fs.readFileSync(diskPath);
    const isImage = record.kind === "image" || record.kind === "frame";

    const headers = new Headers();
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set(
      "Cache-Control",
      record.project_id ? "private, max-age=3600" : "no-store"
    );

    if (isImage) {
      const payload = isThumb
        ? await generateImageThumbnail(fileBuffer)
        : fileBuffer;
      headers.set("Content-Type", "image/webp");
      headers.set("Content-Length", String(payload.byteLength));
      headers.set("Content-Disposition", "inline");

      const response = new NextResponse(new Uint8Array(payload), {
        status: 200,
        headers,
      });
      mergeSetCookieHeaders(responseHeaders, response);
      return response;
    }

    // Paksa dokumen (terutama HTML) diunduh sebagai lampiran aman agar tidak dirender aktif oleh browser.
    const safeMime =
      record.mime === "text/html"
        ? "text/plain; charset=utf-8"
        : record.mime === "application/pdf"
          ? "application/pdf"
          : `${record.mime}; charset=utf-8`;

    headers.set("Content-Type", safeMime);
    headers.set("Content-Length", String(fileBuffer.byteLength));
    headers.set(
      "Content-Disposition",
      buildContentDisposition(record.filename)
    );

    const response = new NextResponse(new Uint8Array(fileBuffer), {
      status: 200,
      headers,
    });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal membaca berkas lampiran", { attachmentId: id, error });
    const errorResponse = apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memuat lampiran.",
      500
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }
}

export async function DELETE(
  request: Request,
  context: RouteContext
): Promise<NextResponse> {
  const originCheck = verifyOrigin(request);
  if (!originCheck.ok) {
    return originCheck.response;
  }

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  const authResult = await requireSession(request, {
    responseHeaders,
    refresh: true,
  });

  if (!authResult.ok) {
    return authResult.response;
  }

  const { id } = await context.params;

  try {
    const db = getDb();
    const deleted = deleteAttachment(db, id);
    if (!deleted) {
      const notFound = apiError("NOT_FOUND", "Lampiran tidak ditemukan.", 404);
      mergeSetCookieHeaders(responseHeaders, notFound);
      return notFound;
    }

    logger.info("Lampiran dihapus", { attachmentId: id });
    const response = new NextResponse(null, { status: 204 });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal menghapus lampiran", { attachmentId: id, error });
    const errorResponse = apiError(
      "INTERNAL",
      "Terjadi kesalahan saat menghapus lampiran.",
      500
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }
}
