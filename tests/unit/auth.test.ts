import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parseOptions } from "@node-rs/argon2";
import { afterEach, describe, expect, it } from "vitest";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import {
  decryptSecret,
  deriveEncryptionKey,
  deriveSessionPassword,
  encryptSecret,
} from "@/server/auth/crypto";
import { isHttpsRequest, verifyOrigin } from "@/server/auth/http";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import {
  checkLoginRateLimit,
  formatRemainingLockTime,
  getClientIp,
  isLoopbackAddress,
  LOGIN_CLEANUP_INTERVAL,
  LOGIN_LOCKOUT_MS,
  LOGIN_WINDOW_MS,
  recordLoginAttempt,
} from "@/server/auth/rate-limit";
import { createDbClient } from "@/server/db/client";
import { loginAttempts } from "@/server/db/schema";

const MIGRATE_SCRIPT = path.join(process.cwd(), "scripts", "migrate.mjs");

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-auth-unit-"));
}

function createMigratedDb(dataDir: string) {
  execFileSync(process.execPath, [MIGRATE_SCRIPT], {
    env: { ...process.env, DATA_DIR: dataDir },
    stdio: "pipe",
  });
  return createDbClient(path.join(dataDir, "rencanaku.db"));
}

describe("auth crypto (AES-256-GCM + HKDF)", () => {
  const tempDirs: string[] = [];
  const originalSecret = process.env.APP_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.APP_SECRET;
    } else {
      process.env.APP_SECRET = originalSecret;
    }
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("melakukan enkripsi dan dekripsi bolak-balik dalam format iv.tag.ciphertext base64", () => {
    const opts = { secret: "master-secret-for-testing-1234567890" };
    const plain = "sk-test-rahasia-unicode-🚀";

    const encryptedA = encryptSecret(plain, opts);
    const encryptedB = encryptSecret(plain, opts);

    expect(encryptedA).not.toBe(encryptedB);
    const parts = encryptedA.split(".");
    expect(parts).toHaveLength(3);
    expect(Buffer.from(parts[0], "base64")).toHaveLength(12);
    expect(Buffer.from(parts[1], "base64")).toHaveLength(16);

    expect(decryptSecret(encryptedA, opts)).toBe(plain);
    expect(decryptSecret(encryptedB, opts)).toBe(plain);

    const emptyEnc = encryptSecret("", opts);
    expect(decryptSecret(emptyEnc, opts)).toBe("");
  });

  it("memisahkan kunci enkripsi dan kunci sesi lewat HKDF", () => {
    const opts = { secret: "shared-master-secret-abcdef" };
    const encKey = deriveEncryptionKey(opts);
    const sessionPwd = deriveSessionPassword(opts);

    expect(encKey).toHaveLength(32);
    expect(sessionPwd.length).toBeGreaterThanOrEqual(32);
    expect(encKey.toString("base64url")).not.toBe(sessionPwd);
  });

  it("menolak data yang dimodifikasi, format salah, atau kunci berbeda", () => {
    const optsA = { secret: "secret-alpha-123456" };
    const optsB = { secret: "secret-beta-654321" };
    const encrypted = encryptSecret("data-penting", optsA);
    const [iv, tag] = encrypted.split(".");

    const tamperedCipher = `${iv}.${tag}.${Buffer.from("tampered").toString("base64")}`;
    expect(() => decryptSecret(tamperedCipher, optsA)).toThrow();
    expect(() => decryptSecret(encrypted, optsB)).toThrow();
    expect(() => decryptSecret("hanya.dua", optsA)).toThrow();
    expect(() => decryptSecret("!!!.@@@.###", optsA)).toThrow();
  });

  it("menggunakan data/.secret bila APP_SECRET tidak diatur", () => {
    delete process.env.APP_SECRET;
    const dataDir = createTempDir();
    tempDirs.push(dataDir);

    const encrypted = encryptSecret("nilai-lokal", { dataDir });
    const secretFile = path.join(dataDir, ".secret");
    expect(fs.existsSync(secretFile)).toBe(true);
    expect(fs.statSync(secretFile).mode & 0o777).toBe(0o600);
    expect(decryptSecret(encrypted, { dataDir })).toBe("nilai-lokal");
  });
});

describe("auth password (argon2id)", () => {
  it("menghasilkan hash argon2id dengan parameter minimum 19 MiB, t=2, p=1", async () => {
    const password = "password-kuat-12345";
    const hashA = await hashPassword(password);
    const hashB = await hashPassword(password);

    expect(hashA).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(hashA).not.toBe(hashB);

    const parsed = parseOptions(hashA);
    expect(parsed.algorithm).toBe(2);
    expect(parsed.memoryCost).toBeGreaterThanOrEqual(19456);
    expect(parsed.timeCost).toBe(2);
    expect(parsed.parallelism).toBe(1);

    expect(await verifyPassword(hashA, password)).toBe(true);
    expect(await verifyPassword(hashA, "password-salah-12345")).toBe(false);
    expect(await verifyPassword(hashA, "")).toBe(false);
    expect(await verifyPassword("not-a-hash", password)).toBe(false);
  });
});

describe("auth rate limit", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("mengunci IP selama 15 menit setelah 5 gagal dalam 10 menit", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const { db, sqlite } = createMigratedDb(dataDir);

    try {
      const baseMs = Date.parse("2026-12-20T10:00:00.000Z");
      const ip = "100.64.0.10";

      for (let i = 0; i < 4; i += 1) {
        recordLoginAttempt(db, ip, false, new Date(baseMs + i * 60_000));
        expect(
          checkLoginRateLimit(db, ip, new Date(baseMs + i * 60_000 + 1000))
            .allowed
        ).toBe(true);
      }

      // Kegagalan ke-5 pada menit ke-4 memicu kunci 15 menit (sampai menit ke-19)
      const fifthFailureAt = new Date(baseMs + 4 * 60_000);
      recordLoginAttempt(db, ip, false, fifthFailureAt);

      const lockedNow = checkLoginRateLimit(
        db,
        ip,
        new Date(fifthFailureAt.getTime() + 1000)
      );
      expect(lockedNow.allowed).toBe(false);
      expect(lockedNow.scope).toBe("ip");
      expect(lockedNow.retryAfterSeconds).toBe(15 * 60 - 1);

      // Masih terkunci pada menit ke-11 setelah gagal ke-5 (tidak lepas di menit ke-10)
      const lockedAfter11m = checkLoginRateLimit(
        db,
        ip,
        new Date(fifthFailureAt.getTime() + 11 * 60_000)
      );
      expect(lockedAfter11m.allowed).toBe(false);
      expect(lockedAfter11m.retryAfterSeconds).toBe(4 * 60);
      expect(formatRemainingLockTime(lockedAfter11m.retryAfterSeconds)).toBe(
        "4 menit"
      );

      // IP lain masih boleh masuk
      expect(
        checkLoginRateLimit(
          db,
          "100.64.0.20",
          new Date(fifthFailureAt.getTime() + 1000)
        ).allowed
      ).toBe(true);

      // Lepas tepat setelah 15 menit
      const unlocked = checkLoginRateLimit(
        db,
        ip,
        new Date(fifthFailureAt.getTime() + LOGIN_LOCKOUT_MS + 1000)
      );
      expect(unlocked.allowed).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("tidak mengunci bila 5 gagal tersebar melebihi jendela 10 menit", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const { db, sqlite } = createMigratedDb(dataDir);

    try {
      const baseMs = Date.parse("2026-12-20T10:00:00.000Z");
      const ip = "100.64.0.30";

      recordLoginAttempt(db, ip, false, new Date(baseMs));
      recordLoginAttempt(db, ip, false, new Date(baseMs + 3 * 60_000));
      recordLoginAttempt(db, ip, false, new Date(baseMs + 6 * 60_000));
      recordLoginAttempt(db, ip, false, new Date(baseMs + 9 * 60_000));
      recordLoginAttempt(
        db,
        ip,
        false,
        new Date(baseMs + LOGIN_WINDOW_MS + 5_000)
      );

      const status = checkLoginRateLimit(
        db,
        ip,
        new Date(baseMs + LOGIN_WINDOW_MS + 6_000)
      );
      expect(status.allowed).toBe(true);
    } finally {
      sqlite.close();
    }
  });

  it("mengunci secara global setelah 10 gagal dalam 10 menit dari berbagai IP", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const { db, sqlite } = createMigratedDb(dataDir);

    try {
      const baseMs = Date.parse("2026-12-20T10:00:00.000Z");
      for (let i = 0; i < 10; i += 1) {
        recordLoginAttempt(
          db,
          `100.64.1.${i}`,
          false,
          new Date(baseMs + i * 30_000)
        );
      }

      const freshIpStatus = checkLoginRateLimit(
        db,
        "100.64.9.9",
        new Date(baseMs + 10 * 30_000)
      );
      expect(freshIpStatus.allowed).toBe(false);
      expect(freshIpStatus.scope).toBe("global");
    } finally {
      sqlite.close();
    }
  });

  it("membersihkan login_attempts lebih tua dari 24 jam tiap 100 login", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const { db, sqlite } = createMigratedDb(dataDir);

    try {
      const now = new Date("2026-12-20T12:00:00.000Z");
      const oldIso = new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString();

      db.insert(loginAttempts)
        .values({ ip: "127.0.0.1", success: 0, at: oldIso })
        .run();

      for (let i = 2; i <= LOGIN_CLEANUP_INTERVAL; i += 1) {
        recordLoginAttempt(db, "127.0.0.1", true, now);
      }

      const remaining = db.select().from(loginAttempts).all();
      expect(remaining.some((row) => row.at === oldIso)).toBe(false);
    } finally {
      sqlite.close();
    }
  });

  it("hanya membaca x-forwarded-for bila koneksi berasal dari loopback", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("203.0.113.5")).toBe(false);

    const req = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: { "x-forwarded-for": "100.64.0.77, 127.0.0.1" },
    });

    expect(getClientIp(req, "127.0.0.1")).toBe("100.64.0.77");
    expect(getClientIp(req, "::1")).toBe("100.64.0.77");
    expect(getClientIp(req, "203.0.113.5")).toBe("203.0.113.5");
  });
});

describe("Origin check, HTTPS detection, dan validasi next", () => {
  it("memverifikasi Origin terhadap Host atau x-forwarded-host", () => {
    const okHost = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
      },
    });
    expect(verifyOrigin(okHost).ok).toBe(true);

    const okForwarded = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        "x-forwarded-host": "rencanaku.tailnet.ts.net",
        origin: "https://rencanaku.tailnet.ts.net",
      },
    });
    expect(verifyOrigin(okForwarded).ok).toBe(true);

    const badOrigin = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "https://evil.example",
      },
    });
    const badResult = verifyOrigin(badOrigin);
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.response.status).toBe(403);
    }

    const nullOrigin = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin: "null" },
    });
    expect(verifyOrigin(nullOrigin).ok).toBe(false);

    const badReferer = new Request("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        referer: "https://evil.example/form",
      },
    });
    expect(verifyOrigin(badReferer).ok).toBe(false);

    const getReq = new Request("http://127.0.0.1:3000/api/auth/session", {
      method: "GET",
      headers: { host: "127.0.0.1:3000", origin: "https://evil.example" },
    });
    expect(verifyOrigin(getReq).ok).toBe(true);
  });

  it("mendeteksi HTTPS dari URL atau x-forwarded-proto khusus loopback", () => {
    const httpsUrl = new Request("https://example.local/api/auth/login");
    expect(isHttpsRequest(httpsUrl)).toBe(true);

    const proxiedHttp = new Request("http://127.0.0.1:3000/api/auth/login", {
      headers: { "x-forwarded-proto": "https" },
    });
    expect(isHttpsRequest(proxiedHttp, "127.0.0.1")).toBe(true);
    expect(isHttpsRequest(proxiedHttp, "203.0.113.5")).toBe(false);
  });

  it("membatasi parameter next hanya ke path internal aman", () => {
    expect(sanitizeNextPath("/settings")).toBe("/settings");
    expect(sanitizeNextPath("/project/abc?tab=prd#bagian-1")).toBe(
      "/project/abc?tab=prd#bagian-1"
    );
    expect(sanitizeNextPath("https://evil.example")).toBe("/");
    expect(sanitizeNextPath("//evil.example/steal")).toBe("/");
    expect(sanitizeNextPath("/\\evil.example")).toBe("/");
    expect(sanitizeNextPath("/login")).toBe("/");
    expect(sanitizeNextPath("/login?next=/settings")).toBe("/");
    expect(sanitizeNextPath("/api/health")).toBe("/");
    expect(sanitizeNextPath(undefined)).toBe("/");
  });
});
