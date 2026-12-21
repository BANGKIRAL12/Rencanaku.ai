import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { fetchGatewayModels } from "@/server/ai/models";
import { apiError, mergeSetCookieHeaders } from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { listModels, syncModelsCache } from "@/server/db/models";
import { getDefaultModelId, getGatewayConfig } from "@/server/db/settings";

export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<NextResponse> {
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
    const cached = listModels(db);
    const defaultModelId = getDefaultModelId(db);

    if (cached.length > 0) {
      const response = NextResponse.json(
        {
          models: cached,
          fromCache: true,
          defaultModelId,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
      mergeSetCookieHeaders(responseHeaders, response);
      return response;
    }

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
      logger.warn("Gagal mengambil daftar model dari gateway saat cache kosong", {
        code: result.code,
        status: result.status,
      });
      const errorResponse = apiError(
        result.code,
        result.message,
        result.status
      );
      mergeSetCookieHeaders(responseHeaders, errorResponse);
      return errorResponse;
    }

    const synced = syncModelsCache(db, result.models);
    logger.info("Daftar model dimuat dari gateway", {
      modelCount: synced.length,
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
    logger.error("Gagal memuat daftar model", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memuat daftar model.",
      500
    );
  }
}
