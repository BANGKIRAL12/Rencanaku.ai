import { NextResponse } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  mergeSetCookieHeaders,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { testGatewayConnection } from "@/server/ai/test-gateway";
import { getDb } from "@/server/db/client";
import { getGatewayConfig, normalizeBaseUrl } from "@/server/db/settings";
import { GATEWAY_SETTINGS_LIMITS } from "@/types/settings";

export const dynamic = "force-dynamic";

const testConnectionBodySchema = z
  .object({
    baseUrl: z.string({ error: "Base URL wajib berupa teks." }).optional(),
    apiKey: z
      .string({ error: "API key wajib berupa teks." })
      .max(
        GATEWAY_SETTINGS_LIMITS.apiKeyMax,
        `API key maksimal ${GATEWAY_SETTINGS_LIMITS.apiKeyMax} karakter.`
      )
      .optional(),
  })
  .strict();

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

  let bodyInput: { baseUrl?: string; apiKey?: string } = {};
  const rawText = await request.text();
  if (rawText.trim().length > 0) {
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText) as unknown;
    } catch {
      return apiError("VALIDATION", "Format JSON tidak valid.", 422);
    }

    const parsed = testConnectionBodySchema.safeParse(rawJson);
    if (!parsed.success) {
      return apiError("VALIDATION", "Data tes koneksi tidak valid.", 422, {
        fieldErrors: extractZodFieldErrors(parsed.error.issues),
      });
    }
    bodyInput = parsed.data;
  }

  try {
    const db = getDb();
    const saved = getGatewayConfig(db);
    const hasDraftBaseUrl =
      bodyInput.baseUrl !== undefined && bodyInput.baseUrl.trim().length > 0;
    const baseUrlToTest = hasDraftBaseUrl ? bodyInput.baseUrl! : saved.baseUrl;

    if (!baseUrlToTest.trim()) {
      return apiError(
        "VALIDATION",
        "Base URL wajib diisi dengan awalan http:// atau https://.",
        422,
        { fieldErrors: { baseUrl: ["Base URL wajib diisi."] } }
      );
    }

    // Hanya gunakan API key tersimpan bila menguji Base URL yang sama agar key tidak terkirim ke host lain.
    const normalizedDraft = normalizeBaseUrl(baseUrlToTest);
    const matchesSavedBaseUrl =
      normalizedDraft.ok &&
      saved.baseUrl.length > 0 &&
      normalizedDraft.value === saved.baseUrl;

    const draftApiKey =
      bodyInput.apiKey !== undefined && bodyInput.apiKey.trim().length > 0
        ? bodyInput.apiKey.trim()
        : null;

    const apiKeyToUse = draftApiKey ?? (matchesSavedBaseUrl ? saved.apiKey : null);

    const result = await testGatewayConnection({
      baseUrl: baseUrlToTest,
      apiKey: apiKeyToUse,
    });

    if (!result.ok) {
      const errorResponse = apiError(
        result.code,
        result.message,
        result.status
      );
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }

    logger.info("Tes koneksi gateway berhasil", {
      modelCount: result.data.modelCount,
    });

    const response = NextResponse.json(
      { ok: true, modelCount: result.data.modelCount },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal menguji koneksi gateway", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat menguji koneksi gateway.",
      500
    );
  }
}
