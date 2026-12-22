import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import {
  apiError,
  mergeSetCookieHeaders,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { transcribeWithGateway } from "@/server/ai/transcribe";
import { getDb } from "@/server/db/client";
import { getGatewayConfig, getGeneralSettings } from "@/server/db/settings";
import { VOICE_LIMITS } from "@/types/voice";

export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES =
  VOICE_LIMITS.maxAudioBytes + VOICE_LIMITS.maxMultipartOverheadBytes;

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
        "Ukuran rekaman melebihi batas 25 MB.",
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

  const audioEntry = formData.get("audio");
  if (!(audioEntry instanceof File)) {
    const errorResponse = apiError(
      "VALIDATION",
      "Berkas audio wajib disertakan pada field audio.",
      422,
      { fieldErrors: { audio: ["Berkas audio wajib disertakan."] } }
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }

  if (audioEntry.size === 0) {
    const errorResponse = apiError(
      "VALIDATION",
      "Berkas audio kosong.",
      422,
      { fieldErrors: { audio: ["Berkas audio kosong."] } }
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }

  if (audioEntry.size > VOICE_LIMITS.maxAudioBytes) {
    const errorResponse = apiError(
      "VALIDATION",
      "Ukuran rekaman melebihi batas 25 MB.",
      422,
      { fieldErrors: { audio: ["Ukuran rekaman melebihi batas 25 MB."] } }
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }

  try {
    const db = getDb();
    const gateway = getGatewayConfig(db);
    const general = getGeneralSettings(db);

    const audioBytes = new Uint8Array(await audioEntry.arrayBuffer());
    const result = await transcribeWithGateway({
      baseUrl: gateway.baseUrl,
      apiKey: gateway.apiKey,
      model: general.transcriptionModel,
      speechLang: general.speechLang,
      audioBytes,
      filename: audioEntry.name || "rekaman.webm",
      mimeType: audioEntry.type || "",
      signal: request.signal,
    });

    if (!result.ok) {
      logger.warn("Transkripsi gateway gagal", {
        status: result.status,
        code: result.code,
        sizeBytes: audioBytes.byteLength,
      });
      const errorResponse = apiError(result.code, result.message, result.status);
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }

    logger.info("Transkripsi gateway selesai", {
      sizeBytes: audioBytes.byteLength,
      durationMs: result.durationMs,
      model: general.transcriptionModel.trim(),
    });

    const response = NextResponse.json(
      { text: result.text },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Terjadi kesalahan saat transkripsi audio", { error });
    const errorResponse = apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memproses transkripsi audio.",
      500
    );
    mergeSetCookieHeaders(responseHeaders, errorResponse);
    return errorResponse;
  }
}
