import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { fetchGatewayModels } from "@/server/ai/models";
import {
  apiError,
  mergeSetCookieHeaders,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listModels, syncModelsCache } from "@/server/db/models";
import { getDefaultModelId, getGatewayConfig } from "@/server/db/settings";

export const dynamic = "force-dynamic";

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

  try {
    const db = getDb();
    const defaultModelId = getDefaultModelId(db);
    const gateway = getGatewayConfig(db);

    if (!gateway.baseUrl) {
      const errorResponse = apiError(
        "GATEWAY_NOT_CONFIGURED",
        "Gateway belum diatur. Simpan Base URL di Pengaturan terlebih dahulu.",
        409
      );
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }

    const result = await fetchGatewayModels({
      baseUrl: gateway.baseUrl,
      apiKey: gateway.apiKey,
    });

    if (!result.ok) {
      const cached = listModels(db);
      logger.warn("Gagal memuat ulang daftar model dari gateway", {
        code: result.code,
        status: result.status,
        hasCache: cached.length > 0,
      });

      if (cached.length > 0) {
        const warningResponse = NextResponse.json(
          {
            models: cached,
            fromCache: true,
            defaultModelId,
            warning: result.message,
          },
          { status: 200, headers: { "Cache-Control": "no-store" } }
        );
        mergeSetCookieHeaders(responseHeaders, warningResponse);
        return warningResponse;
      }

      const errorResponse = apiError(
        result.code,
        result.message,
        result.status
      );
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }

    const synced = syncModelsCache(db, result.models);
    logger.info("Daftar model berhasil dimuat ulang", {
      modelCount: synced.length,
      availableCount: synced.filter((model) => model.available).length,
    });

    const response = NextResponse.json(
      {
        models: synced,
        fromCache: false,
        defaultModelId,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal memuat ulang daftar model", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memuat ulang daftar model.",
      500
    );
  }
}
