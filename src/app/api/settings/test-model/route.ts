import { NextResponse } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  mergeSetCookieHeaders,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { testGatewayModel } from "@/server/ai/test-gateway";
import { getDb } from "@/server/db/client";
import {
  getDefaultModelId,
  getGatewayConfig,
  normalizeBaseUrl,
} from "@/server/db/settings";
import { GATEWAY_SETTINGS_LIMITS } from "@/types/settings";

export const dynamic = "force-dynamic";

const testModelBodySchema = z
  .object({
    modelId: z
      .string({ error: "ID model wajib berupa teks." })
      .trim()
      .min(1, "ID model wajib diisi untuk tes model.")
      .max(
        GATEWAY_SETTINGS_LIMITS.modelIdMax,
        `ID model maksimal ${GATEWAY_SETTINGS_LIMITS.modelIdMax} karakter.`
      )
      .optional(),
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

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const parsed = testModelBodySchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data tes model tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const saved = getGatewayConfig(db);
    const hasDraftBaseUrl =
      parsed.data.baseUrl !== undefined && parsed.data.baseUrl.trim().length > 0;
    const baseUrlToTest = hasDraftBaseUrl ? parsed.data.baseUrl! : saved.baseUrl;

    if (!baseUrlToTest.trim()) {
      return apiError(
        "GATEWAY_NOT_CONFIGURED",
        "Atur Base URL gateway terlebih dahulu sebelum menguji model.",
        409
      );
    }

    const modelId = parsed.data.modelId ?? getDefaultModelId(db) ?? "";
    if (!modelId.trim()) {
      return apiError(
        "VALIDATION",
        "Masukkan ID model terlebih dahulu untuk tes model.",
        422,
        { fieldErrors: { modelId: ["ID model wajib diisi."] } }
      );
    }

    const normalizedDraft = normalizeBaseUrl(baseUrlToTest);
    const matchesSavedBaseUrl =
      normalizedDraft.ok &&
      saved.baseUrl.length > 0 &&
      normalizedDraft.value === saved.baseUrl;

    const draftApiKey =
      parsed.data.apiKey !== undefined && parsed.data.apiKey.trim().length > 0
        ? parsed.data.apiKey.trim()
        : null;

    const apiKeyToUse = draftApiKey ?? (matchesSavedBaseUrl ? saved.apiKey : null);

    const result = await testGatewayModel({
      baseUrl: baseUrlToTest,
      apiKey: apiKeyToUse,
      modelId,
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

    logger.info("Tes model gateway berhasil", {
      modelId: result.data.modelId,
      latencyMs: result.data.latencyMs,
    });

    const response = NextResponse.json(
      {
        ok: true,
        latencyMs: result.data.latencyMs,
        modelId: result.data.modelId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal menguji model gateway", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat menguji model gateway.",
      500
    );
  }
}
