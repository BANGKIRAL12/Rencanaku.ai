import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import {
  apiError,
  extractZodFieldErrors,
  mergeSetCookieHeaders,
  parseJsonBody,
  verifyOrigin,
} from "@/server/auth/http";
import { requireSession } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import {
  getPublicSettings,
  updateSettings,
  updateSettingsSchema,
} from "@/server/db/settings";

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
    const data = getPublicSettings(db);
    const response = NextResponse.json(data, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal memuat pengaturan", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat memuat pengaturan.",
      500
    );
  }
}

export async function PUT(request: Request): Promise<NextResponse> {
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

  const parsed = updateSettingsSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return apiError("VALIDATION", "Data pengaturan tidak valid.", 422, {
      fieldErrors: extractZodFieldErrors(parsed.error.issues),
    });
  }

  try {
    const db = getDb();
    const result = updateSettings(db, parsed.data);

    logger.info("Pengaturan diperbarui", {
      gatewayUpdated: parsed.data.gateway !== undefined,
      generalUpdated: parsed.data.general !== undefined,
      apiKeyCleared: parsed.data.clearApiKey === true,
      apiKeyUpdated:
        typeof parsed.data.apiKey === "string" &&
        parsed.data.apiKey.trim().length > 0,
      cacheCleared: result.gatewayChanged,
    });

    const response = NextResponse.json(result.settings, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
    mergeSetCookieHeaders(responseHeaders, response);
    return response;
  } catch (error) {
    logger.error("Gagal menyimpan pengaturan", { error });
    return apiError(
      "INTERNAL",
      "Terjadi kesalahan saat menyimpan pengaturan.",
      500
    );
  }
}
