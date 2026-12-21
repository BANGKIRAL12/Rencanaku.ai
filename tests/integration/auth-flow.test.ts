import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as changePasswordPost } from "@/app/api/auth/change-password/route";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as sessionGet } from "@/app/api/auth/session/route";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { proxy } from "@/proxy";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb } from "@/server/db/client";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const RESET_SCRIPT = path.join(PROJECT_ROOT, "scripts", "reset-password.mjs");

function extractSessionCookie(response: Response): string {
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const list =
    typeof getSetCookie === "function"
      ? getSetCookie.call(response.headers)
      : [response.headers.get("set-cookie") ?? ""];

  const found = list.find((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`));
  return found ?? "";
}

function cookiePair(setCookieHeader: string): string {
  return setCookieHeader.split(";")[0] ?? "";
}

function makeRequest(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    origin?: string;
    host?: string;
    forwardedProto?: string;
    forwardedFor?: string;
  } = {}
): Request {
  const parsed = new URL(url);
  const headers = new Headers();
  headers.set("host", options.host ?? parsed.host);

  if (options.method && options.method !== "GET") {
    headers.set("content-type", "application/json");
    headers.set("origin", options.origin ?? parsed.origin);
  }
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  if (options.forwardedProto) {
    headers.set("x-forwarded-proto", options.forwardedProto);
  }
  if (options.forwardedFor) {
    headers.set("x-forwarded-for", options.forwardedFor);
  }

  return new Request(url, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

describe("integrasi alur autentikasi", () => {
  let dataDir = "";
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(() => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-auth-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "integration-test-secret-key-at-least-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });
  });

  afterEach(() => {
    closeDb();
    if (originalDataDir === undefined) {
      delete process.env.DATA_DIR;
    } else {
      process.env.DATA_DIR = originalDataDir;
    }
    if (originalSecret === undefined) {
      delete process.env.APP_SECRET;
    } else {
      process.env.APP_SECRET = originalSecret;
    }
    if (originalHost === undefined) {
      delete process.env.APP_HOST;
    } else {
      process.env.APP_HOST = originalHost;
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("menjalankan siklus setup, session, login, change-password, invalidasi sesi lama, dan logout", async () => {
    // Belum dikonfigurasi
    const initialSession = await sessionGet(
      makeRequest("http://127.0.0.1:3000/api/auth/session")
    );
    expect(initialSession.status).toBe(200);
    expect(await initialSession.json()).toEqual({
      authenticated: false,
      configured: false,
    });

    // Validasi setup: terlalu pendek & konfirmasi berbeda
    const shortRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "pendek", confirm: "pendek" },
      })
    );
    expect(shortRes.status).toBe(422);
    const shortJson = (await shortRes.json()) as {
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    expect(shortJson.error.code).toBe("VALIDATION");
    expect(shortJson.error.fieldErrors?.password).toBeDefined();

    const mismatchRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-awal-123", confirm: "password-beda-123" },
      })
    );
    expect(mismatchRes.status).toBe(422);

    // Setup berhasil + cek atribut cookie
    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-awal-123", confirm: "password-awal-123" },
        forwardedProto: "https",
      })
    );
    expect(setupRes.status).toBe(201);
    expect(await setupRes.json()).toEqual({ ok: true });

    const setupSetCookie = extractSessionCookie(setupRes);
    expect(setupSetCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setupSetCookie).toMatch(/HttpOnly/i);
    expect(setupSetCookie).toMatch(/SameSite=None/i);
    expect(setupSetCookie).toMatch(/Partitioned/i);
    expect(setupSetCookie).toMatch(/Secure/i);
    const oldSessionCookie = cookiePair(setupSetCookie);

    // Setup kedua harus 409 ALREADY_CONFIGURED
    const secondSetup = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-lain-123", confirm: "password-lain-123" },
      })
    );
    expect(secondSetup.status).toBe(409);
    const secondSetupJson = (await secondSetup.json()) as {
      error: { code: string };
    };
    expect(secondSetupJson.error.code).toBe("ALREADY_CONFIGURED");

    // Sesi valid setelah setup
    const activeSession = await sessionGet(
      makeRequest("http://127.0.0.1:3000/api/auth/session", {
        cookie: oldSessionCookie,
      })
    );
    expect(await activeSession.json()).toEqual({
      authenticated: true,
      configured: true,
    });

    // Login gagal selalu generik
    const badLogin = await loginPost(
      makeRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: { password: "salah-banget-123" },
        forwardedFor: "100.64.0.5",
      })
    );
    expect(badLogin.status).toBe(401);
    const badLoginJson = (await badLogin.json()) as {
      error: { code: string; message: string };
    };
    expect(badLoginJson.error.code).toBe("INVALID_CREDENTIALS");
    expect(badLoginJson.error.message).toBe("Password salah.");

    // Login berhasil dan sanitasi `next`
    const okLogin = await loginPost(
      makeRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: { password: "password-awal-123", next: "/settings" },
        forwardedFor: "100.64.0.5",
      })
    );
    expect(okLogin.status).toBe(200);
    expect(await okLogin.json()).toEqual({ ok: true, next: "/settings" });
    const okLoginSetCookie = extractSessionCookie(okLogin);
    expect(okLoginSetCookie).toMatch(/HttpOnly/i);
    expect(okLoginSetCookie).toMatch(/SameSite=Lax/i);
    expect(okLoginSetCookie).not.toMatch(/Secure/i);
    const browserACookie = cookiePair(okLoginSetCookie);

    const externalNextLogin = await loginPost(
      makeRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: {
          password: "password-awal-123",
          next: "https://evil.example/phish",
        },
        forwardedFor: "100.64.0.5",
      })
    );
    expect(await externalNextLogin.json()).toEqual({ ok: true, next: "/" });

    // Ubah password dengan password lama salah -> 401
    const wrongCurrent = await changePasswordPost(
      makeRequest("http://127.0.0.1:3000/api/auth/change-password", {
        method: "POST",
        cookie: browserACookie,
        body: {
          current: "bukan-password-ini",
          next: "password-baru-456",
          confirm: "password-baru-456",
        },
      })
    );
    expect(wrongCurrent.status).toBe(401);

    // Ubah password berhasil -> 204, epoch naik, sesi lama ditolak
    const changeRes = await changePasswordPost(
      makeRequest("http://127.0.0.1:3000/api/auth/change-password", {
        method: "POST",
        cookie: browserACookie,
        body: {
          current: "password-awal-123",
          next: "password-baru-456",
          confirm: "password-baru-456",
        },
      })
    );
    expect(changeRes.status).toBe(204);
    const updatedCookie = cookiePair(extractSessionCookie(changeRes));

    // Sesi lama tidak valid
    const staleSession = await sessionGet(
      makeRequest("http://127.0.0.1:3000/api/auth/session", {
        cookie: oldSessionCookie,
      })
    );
    expect(await staleSession.json()).toEqual({
      authenticated: false,
      configured: true,
    });

    const staleChange = await changePasswordPost(
      makeRequest("http://127.0.0.1:3000/api/auth/change-password", {
        method: "POST",
        cookie: oldSessionCookie,
        body: {
          current: "password-baru-456",
          next: "password-ketiga-789",
          confirm: "password-ketiga-789",
        },
      })
    );
    expect(staleChange.status).toBe(401);

    // Sesi baru tetap aktif
    const renewedSession = await sessionGet(
      makeRequest("http://127.0.0.1:3000/api/auth/session", {
        cookie: updatedCookie,
      })
    );
    expect(await renewedSession.json()).toEqual({
      authenticated: true,
      configured: true,
    });

    // Logout menghapus sesi
    const logoutRes = await logoutPost(
      makeRequest("http://127.0.0.1:3000/api/auth/logout", {
        method: "POST",
        cookie: updatedCookie,
      })
    );
    expect(logoutRes.status).toBe(204);
    expect(extractSessionCookie(logoutRes)).toMatch(/Max-Age=0/i);
  });

  it("membatasi percobaan login ke-6 dari satu IP dengan 429 dan menolak Origin salah dengan 403", async () => {
    await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-benar-123", confirm: "password-benar-123" },
      })
    );

    const wrongOrigin = await loginPost(
      makeRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        origin: "https://evil.example",
        body: { password: "password-benar-123" },
      })
    );
    expect(wrongOrigin.status).toBe(403);
    const wrongOriginJson = (await wrongOrigin.json()) as {
      error: { code: string };
    };
    expect(wrongOriginJson.error.code).toBe("FORBIDDEN_ORIGIN");

    for (let i = 0; i < 5; i += 1) {
      const res = await loginPost(
        makeRequest("http://127.0.0.1:3000/api/auth/login", {
          method: "POST",
          body: { password: "password-salah-123" },
          forwardedFor: "100.64.5.5",
        })
      );
      expect(res.status).toBe(401);
    }

    const sixth = await loginPost(
      makeRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: { password: "password-benar-123" },
        forwardedFor: "100.64.5.5",
      })
    );
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get("retry-after"))).toBeGreaterThan(0);
    const sixthJson = (await sixth.json()) as {
      error: { code: string; message: string; retryAfterSeconds?: number };
    };
    expect(sixthJson.error.code).toBe("RATE_LIMITED");
    expect(sixthJson.error.retryAfterSeconds).toBeGreaterThan(0);
    expect(sixthJson.error.message).toMatch(/menit|detik/);
  });

  it("proxy melindungi halaman dan API serta menolak Origin salah", async () => {
    // Belum konfigurasi: redirect ke /login
    const unconfiguredReq = new NextRequest("http://127.0.0.1:3000/", {
      headers: { host: "127.0.0.1:3000" },
    });
    const unconfiguredRes = await proxy(unconfiguredReq);
    expect(unconfiguredRes.status).toBe(307);
    expect(unconfiguredRes.headers.get("location")).toBe(
      "http://127.0.0.1:3000/login"
    );

    // Health tetap publik
    const healthRes = await proxy(
      new NextRequest("http://127.0.0.1:3000/api/health", {
        headers: { host: "127.0.0.1:3000" },
      })
    );
    expect(healthRes.status).toBe(200);

    // Setup password
    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-proxy-123", confirm: "password-proxy-123" },
      })
    );
    const validCookie = cookiePair(extractSessionCookie(setupRes));

    // Halaman privat tanpa cookie dialihkan ke /login?next=/settings
    const privPageRes = await proxy(
      new NextRequest("http://127.0.0.1:3000/settings", {
        headers: { host: "127.0.0.1:3000" },
      })
    );
    expect(privPageRes.status).toBe(307);
    expect(privPageRes.headers.get("location")).toBe(
      "http://127.0.0.1:3000/login?next=%2Fsettings"
    );

    // API privat tanpa cookie -> 401
    const privApiRes = await proxy(
      new NextRequest("http://127.0.0.1:3000/api/projects", {
        headers: { host: "127.0.0.1:3000" },
      })
    );
    expect(privApiRes.status).toBe(401);
    const privApiJson = (await privApiRes.json()) as {
      error: { code: string };
    };
    expect(privApiJson.error.code).toBe("UNAUTHENTICATED");

    // Mutating API dengan Origin salah -> 403
    const badOriginProxy = await proxy(
      new NextRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "https://attacker.example",
        },
      })
    );
    expect(badOriginProxy.status).toBe(403);

    // Cookie valid boleh mengakses halaman privat dan /login dialihkan ke /
    const okPage = await proxy(
      new NextRequest("http://127.0.0.1:3000/settings", {
        headers: { host: "127.0.0.1:3000", cookie: validCookie },
      })
    );
    expect(okPage.status).toBe(200);

    const loginRedirect = await proxy(
      new NextRequest("http://127.0.0.1:3000/login?next=/settings", {
        headers: { host: "127.0.0.1:3000", cookie: validCookie },
      })
    );
    expect(loginRedirect.status).toBe(307);
    expect(loginRedirect.headers.get("location")).toBe(
      "http://127.0.0.1:3000/settings"
    );
  });

  it("skrip reset-password menangani DB kosong, mengganti password, menaikkan session_epoch, dan menghapus login_attempts", async () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-empty-"));
    try {
      const emptyRun = spawnSync(process.execPath, [RESET_SCRIPT], {
        env: { ...process.env, DATA_DIR: emptyDir },
        input: "password-baru-123\npassword-baru-123\n",
        encoding: "utf8",
      });
      expect(emptyRun.status).toBe(1);
      expect(emptyRun.stderr).toContain("Belum ada data, jalankan aplikasi dulu");
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }

    // Setup awal dan kunci IP
    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-lama-123", confirm: "password-lama-123" },
      })
    );
    const oldCookie = cookiePair(extractSessionCookie(setupRes));

    for (let i = 0; i < 5; i += 1) {
      await loginPost(
        makeRequest("http://127.0.0.1:3000/api/auth/login", {
          method: "POST",
          body: { password: "salah-sekali-123" },
          forwardedFor: "100.64.9.1",
        })
      );
    }

    // Reset gagal setelah 3 percobaan tidak valid
    const badReset = spawnSync(process.execPath, [RESET_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      input: "pendek\npendek\ntidak-sama-123\nbeda-sekali-123\npendek2\npendek2\n",
      encoding: "utf8",
    });
    expect(badReset.status).toBe(1);

    // Reset sukses
    const okReset = spawnSync(process.execPath, [RESET_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      input: "password-reset-999\npassword-reset-999\n",
      encoding: "utf8",
    });
    expect(okReset.status).toBe(0);

    // Sesi lama ditolak setelah reset
    const oldSessionCheck = await sessionGet(
      makeRequest("http://127.0.0.1:3000/api/auth/session", {
        cookie: oldCookie,
      })
    );
    expect(await oldSessionCheck.json()).toEqual({
      authenticated: false,
      configured: true,
    });

    // Kunci login_attempts telah dikosongkan sehingga login password baru langsung berhasil
    const newLogin = await loginPost(
      makeRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: { password: "password-reset-999" },
        forwardedFor: "100.64.9.1",
      })
    );
    expect(newLogin.status).toBe(200);
  });
});
