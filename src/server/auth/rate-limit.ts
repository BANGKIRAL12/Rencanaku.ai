import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import type { AppDatabase } from "@/server/db/client";
import { loginAttempts } from "@/server/db/schema";

export const LOGIN_WINDOW_MS = 10 * 60 * 1000;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
export const MAX_IP_FAILURES = 5;
export const MAX_GLOBAL_FAILURES = 10;
export const LOGIN_ATTEMPT_RETENTION_MS = 24 * 60 * 60 * 1000;
export const LOGIN_CLEANUP_INTERVAL = 100;

export interface RateLimitStatus {
  allowed: boolean;
  scope?: "ip" | "global";
  retryAfterSeconds: number;
  lockUntil?: string;
}

export function isLoopbackAddress(address: string | null | undefined): boolean {
  if (!address) {
    return false;
  }
  const normalized = address.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (
    normalized === "::1" ||
    normalized === "localhost" ||
    normalized === "127.0.0.1"
  ) {
    return true;
  }
  if (normalized.startsWith("::ffff:127.")) {
    return isIpv4InLoopback(normalized.slice("::ffff:".length));
  }
  return isIpv4InLoopback(normalized);
}

function isIpv4InLoopback(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4 || parts[0] !== "127") {
    return false;
  }
  return parts.every((part) => {
    if (!/^\d{1,3}$/.test(part)) return false;
    const num = Number(part);
    return num >= 0 && num <= 255;
  });
}

function stripPortIfNeeded(rawHost: string): string {
  const trimmed = rawHost.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("[")) {
    const endBracket = trimmed.indexOf("]");
    return endBracket > 0 ? trimmed.slice(1, endBracket) : trimmed;
  }
  const colonCount = (trimmed.match(/:/g) ?? []).length;
  if (colonCount === 1) {
    return trimmed.slice(0, trimmed.indexOf(":"));
  }
  return trimmed;
}

function isRequestFromLoopback(socketIp?: string | null): boolean {
  if (socketIp !== undefined) {
    return isLoopbackAddress(socketIp);
  }
  const appHost = process.env.APP_HOST?.trim() || "127.0.0.1";
  return isLoopbackAddress(appHost);
}

export function getClientIp(request: Request, socketIp?: string | null): string {
  const fromLoopback = isRequestFromLoopback(socketIp);

  if (fromLoopback) {
    const forwardedFor = request.headers.get("x-forwarded-for");
    if (forwardedFor) {
      const firstIp = forwardedFor.split(",")[0]?.trim();
      if (firstIp) {
        return firstIp.slice(0, 64);
      }
    }
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) {
      return realIp.slice(0, 64);
    }
  }

  if (socketIp && socketIp.trim().length > 0) {
    return stripPortIfNeeded(socketIp).slice(0, 64);
  }

  return fromLoopback ? "127.0.0.1" : "unknown";
}

function findLockUntilMs(
  ascendingTimestamps: number[],
  threshold: number,
  nowMs: number
): number | null {
  if (ascendingTimestamps.length < threshold) {
    return null;
  }

  for (let i = ascendingTimestamps.length - 1; i >= threshold - 1; i -= 1) {
    const windowEnd = ascendingTimestamps[i];
    const windowStart = ascendingTimestamps[i - (threshold - 1)];
    if (windowEnd - windowStart <= LOGIN_WINDOW_MS) {
      const lockUntil = windowEnd + LOGIN_LOCKOUT_MS;
      if (lockUntil > nowMs) {
        return lockUntil;
      }
    }
  }

  return null;
}

export function checkLoginRateLimit(
  db: AppDatabase,
  ip: string,
  now: Date = new Date()
): RateLimitStatus {
  const nowMs = now.getTime();
  // Ambil kegagalan dalam rentang kunci + jendela agar kunci 15 menit tidak terpotong di menit ke-10.
  const lookbackIso = new Date(
    nowMs - (LOGIN_LOCKOUT_MS + LOGIN_WINDOW_MS)
  ).toISOString();

  const ipFailures = db
    .select({ at: loginAttempts.at })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.ip, ip),
        eq(loginAttempts.success, 0),
        gte(loginAttempts.at, lookbackIso)
      )
    )
    .orderBy(asc(loginAttempts.at))
    .all()
    .map((row) => Date.parse(row.at))
    .filter((ms) => Number.isFinite(ms) && ms <= nowMs);

  const ipLockUntil = findLockUntilMs(ipFailures, MAX_IP_FAILURES, nowMs);

  const globalFailures = db
    .select({ at: loginAttempts.at })
    .from(loginAttempts)
    .where(
      and(eq(loginAttempts.success, 0), gte(loginAttempts.at, lookbackIso))
    )
    .orderBy(asc(loginAttempts.at))
    .all()
    .map((row) => Date.parse(row.at))
    .filter((ms) => Number.isFinite(ms) && ms <= nowMs);

  const globalLockUntil = findLockUntilMs(
    globalFailures,
    MAX_GLOBAL_FAILURES,
    nowMs
  );

  if (ipLockUntil === null && globalLockUntil === null) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const useGlobal =
    globalLockUntil !== null &&
    (ipLockUntil === null || globalLockUntil >= ipLockUntil);
  const effectiveLockUntil = useGlobal ? globalLockUntil : ipLockUntil!;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((effectiveLockUntil - nowMs) / 1000)
  );

  return {
    allowed: false,
    scope: useGlobal ? "global" : "ip",
    retryAfterSeconds,
    lockUntil: new Date(effectiveLockUntil).toISOString(),
  };
}

export function recordLoginAttempt(
  db: AppDatabase,
  ip: string,
  success: boolean,
  now: Date = new Date()
): void {
  const inserted = db
    .insert(loginAttempts)
    .values({
      ip: ip.slice(0, 64),
      success: success ? 1 : 0,
      at: now.toISOString(),
    })
    .returning({ id: loginAttempts.id })
    .get();

  if (inserted && inserted.id % LOGIN_CLEANUP_INTERVAL === 0) {
    pruneOldLoginAttempts(db, now);
  }
}

export function pruneOldLoginAttempts(
  db: AppDatabase,
  now: Date = new Date()
): number {
  const cutoffIso = new Date(
    now.getTime() - LOGIN_ATTEMPT_RETENTION_MS
  ).toISOString();
  const deleted = db
    .delete(loginAttempts)
    .where(lt(loginAttempts.at, cutoffIso))
    .returning({ id: loginAttempts.id })
    .all();
  return deleted.length;
}

export function clearAllLoginAttempts(db: AppDatabase): void {
  db.delete(loginAttempts).run();
}

export function countRecentFailures(
  db: AppDatabase,
  ip: string | null,
  now: Date = new Date()
): number {
  const windowStartIso = new Date(now.getTime() - LOGIN_WINDOW_MS).toISOString();
  const conditions = ip
    ? and(
        eq(loginAttempts.ip, ip),
        eq(loginAttempts.success, 0),
        gte(loginAttempts.at, windowStartIso)
      )
    : and(eq(loginAttempts.success, 0), gte(loginAttempts.at, windowStartIso));

  return db
    .select({ id: loginAttempts.id })
    .from(loginAttempts)
    .where(conditions)
    .orderBy(desc(loginAttempts.id))
    .all().length;
}

export function formatRemainingLockTime(retryAfterSeconds: number): string {
  const safeSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  if (safeSeconds >= 60) {
    const minutes = Math.ceil(safeSeconds / 60);
    return `${minutes} menit`;
  }
  return `${safeSeconds} detik`;
}
