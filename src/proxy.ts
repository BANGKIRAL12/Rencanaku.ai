import { NextResponse, type NextRequest } from "next/server";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import { apiError, verifyOrigin } from "@/server/auth/http";
import {
  getAuthState,
  getSessionFromProxy,
  isSessionValid,
  SESSION_REFRESH_INTERVAL_MS,
} from "@/server/auth/session";

const PUBLIC_API_ROUTES = new Set([
  "GET /api/health",
  "GET /api/auth/session",
  "POST /api/auth/setup",
  "POST /api/auth/login",
]);

const SKIP_REFRESH_API_ROUTES = new Set([
  "POST /api/auth/logout",
  "POST /api/auth/change-password",
]);

function isPublicApiRoute(method: string, pathname: string): boolean {
  return PUBLIC_API_ROUTES.has(`${method.toUpperCase()} ${pathname}`);
}

function shouldSkipRefresh(method: string, pathname: string): boolean {
  return SKIP_REFRESH_API_ROUTES.has(`${method.toUpperCase()} ${pathname}`);
}

function buildRedirectUrl(request: NextRequest, targetPath: string): URL {
  const safePath = targetPath.startsWith("/") ? targetPath : "/";
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();

  if (host) {
    const protocol =
      forwardedProto === "https" || forwardedProto === "http"
        ? `${forwardedProto}:`
        : request.nextUrl.protocol;
    try {
      return new URL(safePath, `${protocol}//${host}`);
    } catch {
      // Gunakan fallback request.url bila header host tidak valid.
    }
  }

  return new URL(safePath, request.url);
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;
  const method = request.method.toUpperCase();
  const isApi = pathname === "/api" || pathname.startsWith("/api/");

  // Verifikasi Origin pada seluruh permintaan API pengubah data.
  if (isApi) {
    const originCheck = verifyOrigin(request);
    if (!originCheck.ok) {
      return originCheck.response;
    }

    if (isPublicApiRoute(method, pathname)) {
      return NextResponse.next();
    }
  }

  const authState = getAuthState();
  const response = NextResponse.next();
  const session = await getSessionFromProxy(request, response);
  const authenticated = isSessionValid(session, authState);

  if (pathname === "/login") {
    if (authenticated) {
      const target = sanitizeNextPath(request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(buildRedirectUrl(request, target));
    }
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  if (isApi) {
    if (!authenticated) {
      return apiError(
        "UNAUTHENTICATED",
        "Sesi tidak valid atau telah berakhir. Silakan masuk kembali.",
        401
      );
    }

    if (!shouldSkipRefresh(method, pathname)) {
      const nowMs = Date.now();
      if (
        typeof session.lastSeen !== "number" ||
        nowMs - session.lastSeen >= SESSION_REFRESH_INTERVAL_MS
      ) {
        session.lastSeen = nowMs;
        await session.save();
      }
    }

    return response;
  }

  // Halaman aplikasi: alihkan ke /login bila belum ada password atau belum masuk.
  if (!authState.configured) {
    return NextResponse.redirect(buildRedirectUrl(request, "/login"));
  }

  if (!authenticated) {
    const requestedPath = sanitizeNextPath(`${pathname}${search}`);
    const loginPath =
      requestedPath !== "/"
        ? `/login?next=${encodeURIComponent(requestedPath)}`
        : "/login";
    return NextResponse.redirect(buildRedirectUrl(request, loginPath));
  }

  const nowMs = Date.now();
  if (
    typeof session.lastSeen !== "number" ||
    nowMs - session.lastSeen >= SESSION_REFRESH_INTERVAL_MS
  ) {
    session.lastSeen = nowMs;
    await session.save();
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|sitemap\\.xml|robots\\.txt|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff|woff2)$).*)",
  ],
};
