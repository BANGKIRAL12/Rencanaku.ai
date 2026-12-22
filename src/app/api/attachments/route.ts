import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  mergeSetCookieHeaders,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import {
  attachmentMetaSchema,
  createDraftAttachment,
} from "@/server/db/attachments";
import { getDb } from "@/server/db/client";
import { getModelById } from "@/server/db/models";
import { getDefaultModelId } from "@/server/db/settings";
import { AttachmentProcessError } from "@/server/files/errors";
import { processUploadedFile } from "@/server/files/process";
import { ATTACHMENT_LIMITS } from "@/types/attachments";

export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES =
  ATTACHMENT_LIMITS.maxDocumentBytes +
  ATTACHMENT_LIMITS.maxMultipartOverheadBytes;

function readOptionalFormString(
  formData: FormData,
  key: string
): string | undefined {
  const value = formData.get(key);
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function POST(request: Request): Promise<NextResponse> {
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

  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
      const errorResponse = apiError(
        "VALIDATION",
        "Ukuran berkas melebihi batas unggahan (20 MB gambar / 25 MB dokumen).",
        422
      );
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    const errorResponse = apiError(
      "VALIDATION",
      "Format unggahan multipart tidak valid.",
      422
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File)) {
    const errorResponse = apiError(
      "VALIDATION",
      "Berkas lampiran wajib disertakan.",
      422,
      { fieldErrors: { file: ["Berkas lampiran wajib disertakan."] } }
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }

  const parsedMeta = attachmentMetaSchema.safeParse({
    modelId: readOptionalFormString(formData, "modelId"),
    frameGroup: readOptionalFormString(formData, "frameGroup"),
    frameLabel: readOptionalFormString(formData, "frameLabel"),
  });

  if (!parsedMeta.success) {
    const errorResponse = apiError(
      "VALIDATION",
      "Metadata lampiran tidak valid.",
      422,
      { fieldErrors: extractZodFieldErrors(parsedMeta.error.issues) }
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }

  try {
    const db = getDb();
    const effectiveModelId =
      parsedMeta.data.modelId ?? getDefaultModelId(db) ?? null;
    const modelRecord = effectiveModelId
      ? getModelById(db, effectiveModelId)
      : null;
    const canAcceptImages = modelRecord ? modelRecord.supportsImage : true;

    const rawBytes = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(rawBytes);

    const processed = await processUploadedFile({
      filename: fileEntry.name || "lampiran",
      mimeType: fileEntry.type || "",
      buffer,
      frameGroup: parsedMeta.data.frameGroup ?? null,
      frameLabel: parsedMeta.data.frameLabel ?? null,
      canAcceptImages,
    });

    const attachment = createDraftAttachment(db, processed, {
      frameGroup: parsedMeta.data.frameGroup ?? null,
      frameLabel: parsedMeta.data.frameLabel ?? null,
    });

    logger.info("Lampiran draf dibuat", {
      attachmentId: attachment.id,
      kind: attachment.kind,
      sizeBytes: attachment.size_bytes,
      truncated: attachment.truncated,
    });

    const response = NextResponse.json(
      { attachment },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    if (error instanceof AttachmentProcessError) {
      const errorResponse = apiError(error.code, error.message, error.status);
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }

    logger.error("Gagal memproses unggahan lampiran", { error });
    const errorResponse = apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memproses lampiran.",
      500
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }
}
