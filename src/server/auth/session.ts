import { eq } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import {
  getIronSession,
  nextProxyCookies,
  webCookies,
  type IronSession,
  type SessionOptions,
} from "iron-session";
import { logger } from "@/lib/logger";
import { getDb, type AppDatabase } from "@/server/db/client";
import { auth } from "@/server/db/schema";
import { deriveSessionPassword } from "./crypto";
import { apiError, isHttpsRequest } from "./http";
import { isLoopbackAddress } from "./rate-limit";

export const SESSION_COOKIE_NAME = "rencanaku_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 hari
export const SESSION_REFRESH_INTERVAL_MS = 60 * 1000; // perpanjang maksimal tiap 1 menit saat aktif

export interface SessionData {
  authenticated: boolean;
  sessionEpoch: number;
  lastSeen: number;
}

export interface AuthState {
  configured: boolean;
  sessionEpoch: number | null;
  passwordHash: string | null;
}

export interface SessionLookupOptions {
  db?: AppDatabase;
  responseHeaders?: Headers;
  secure?: boolean;
  refresh?: boolean;
  nowMs?: number;
}

export type RequireSessionResult =
  | {
      ok: true;
      session: IronSession<SessionData>;
      authState: AuthState;
    }
  | {
      ok: false;
      response: NextResponse;
      authState: AuthState;
    };

export function getSessionOptions(options: { secure: boolean }): SessionOptions {
  return {
    cookieName: SESSION_COOKIE_NAME,
    password: deriveSessionPassword(),
    ttl: SESSION_TTL_SECONDS,
    cookieOptions: {
      httpOnly: true,
      sameSite: options.secure ? "none" : "lax",
      secure: options.secure,
      ...(options.secure ? { partitioned: true } : {}),
      path: "/",
    },
    onUnsealError: (reason) => {
      if (reason !== "expired") {
        logger.warn("Cookie sesi tidak dapat dibaca", { reason });
      }
    },
  };
}

export function getAuthState(dbOverride?: AppDatabase): AuthState {
  try {
    const db = dbOverride ?? getDb();
    const row = db
      .select({
        passwordHash: auth.password_hash,
        sessionEpoch: auth.session_epoch,
      })
      .from(auth)
      .where(eq(auth.id, 1))
      .get();

    if (!row) {
      return { configured: false, sessionEpoch: null, passwordHash: null };
    }

    return {
      configured: true,
      sessionEpoch: row.sessionEpoch,
      passwordHash: row.passwordHash,
    };
  } catch (error) {
    // Bila skema belum dimigrasi atau DB belum siap, anggap belum terkonfigurasi agar tidak crash 500 di proxy.
    logger.warn("Gagal membaca tabel auth", { error });
    return { configured: false, sessionEpoch: null, passwordHash: null };
  }
}

export function isSessionValid(
  session: Partial<SessionData>,
  authState: Pick<AuthState, "configured" | "sessionEpoch">
): boolean {
  return (
    authState.configured &&
    authState.sessionEpoch !== null &&
    session.authenticated === true &&
    typeof session.sessionEpoch === "number" &&
    session.sessionEpoch === authState.sessionEpoch
  );
}

export async function getSessionFromRequest(
  request: Request,
  responseOrHeaders: Response | Headers,
  options?: { secure?: boolean }
): Promise<IronSession<SessionData>> {
  const secure = options?.secure ?? isHttpsRequest(request);
  return getIronSession<SessionData>(
    webCookies(request, responseOrHeaders),
    getSessionOptions({ secure })
  );
}

export async function getSessionFromProxy(
  request: NextRequest,
  response: NextResponse
): Promise<IronSession<SessionData>> {
  const secure = isHttpsRequest(request);
  return getIronSession<SessionData>(
    nextProxyCookies(request, response),
    getSessionOptions({ secure })
  );
}

export async function isServerRequestHttps(): Promise<boolean> {
  const headerStore = await headers();
  const fromLoopback = isLoopbackAddress(
    process.env.APP_HOST?.trim() || "127.0.0.1"
  );
  if (!fromLoopback) {
    return false;
  }
  const forwardedProto = headerStore
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  return forwardedProto === "https";
}

export async function getSessionFromCookieStore(options?: {
  secure?: boolean;
}): Promise<IronSession<SessionData>> {
  const secure = options?.secure ?? (await isServerRequestHttps());
  return getIronSession<SessionData>(
    await cookies(),
    getSessionOptions({ secure })
  );
}

export async function establishSession(
  session: IronSession<SessionData>,
  sessionEpoch: number,
  nowMs: number = Date.now()
): Promise<void> {
  session.authenticated = true;
  session.sessionEpoch = sessionEpoch;
  session.lastSeen = nowMs;
  await session.save();
}

export async function requireSession(
  request: Request,
  options?: SessionLookupOptions
): Promise<RequireSessionResult> {
  const db = options?.db ?? getDb();
  const authState = getAuthState(db);
  const responseHeaders = options?.responseHeaders ?? new Headers();
  const secure = options?.secure ?? isHttpsRequest(request);
  const session = await getSessionFromRequest(request, responseHeaders, {
    secure,
  });

  if (!isSessionValid(session, authState)) {
    return {
      ok: false,
      authState,
      response: apiError(
        "UNAUTHENTICATED",
        "Sesi tidak valid atau telah berakhir. Silakan masuk kembali.",
        401
      ),
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const shouldRefresh =
    options?.refresh === true &&
    options?.responseHeaders !== undefined &&
    (typeof session.lastSeen !== "number" ||
      nowMs - session.lastSeen >= SESSION_REFRESH_INTERVAL_MS);

  if (shouldRefresh) {
    session.lastSeen = nowMs;
    await session.save();
  }

  return {
    ok: true,
    session,
    authState,
  };
}
