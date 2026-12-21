import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { GET as settingsGet, PUT as settingsPut } from "@/app/api/settings/route";
import { POST as testConnectionPost } from "@/app/api/settings/test-connection/route";
import { POST as testModelPost } from "@/app/api/settings/test-model/route";
import { testGatewayConnection } from "@/server/ai/test-gateway";
import { decryptSecret } from "@/server/auth/crypto";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { modelsCache, settings } from "@/server/db/schema";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const SECRET_API_KEY = "sk-rahasia-sangat-panjang-9876";

function extractSessionCookie(response: Response): string {
  const getSetCookie = (
    response.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;
  const list =
    typeof getSetCookie === "function"
      ? getSetCookie.call(response.headers)
      : [response.headers.get("set-cookie") ?? ""];

  const found = list.find((line) => line.startsWith(`${SESSION_COOKIE_NAME}=`));
  return found ? (found.split(";")[0] ?? "") : "";
}

function makeRequest(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    origin?: string;
  } = {}
): Request {
  const parsed = new URL(url);
  const method = options.method ?? "GET";
  const headers = new Headers();
  headers.set("host", parsed.host);

  if (method !== "GET" && options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (method !== "GET") {
    headers.set("origin", options.origin ?? parsed.origin);
  }
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }

  return new Request(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

async function startMockServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe("integrasi pengaturan gateway, umum, dan tes koneksi", () => {
  let dataDir = "";
  let sessionCookie = "";
  const serversToClose: Array<() => Promise<void>> = [];
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-settings-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "settings-integration-secret-at-least-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-settings-123", confirm: "password-settings-123" },
      })
    );
    expect(setupRes.status).toBe(201);
    sessionCookie = extractSessionCookie(setupRes);
  });

  afterEach(async () => {
    while (serversToClose.length > 0) {
      const close = serversToClose.pop();
      if (close) {
        await close();
      }
    }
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

  it("mewajibkan sesi dan memeriksa Origin pada seluruh endpoint settings", async () => {
    expect(
      (await settingsGet(makeRequest("http://127.0.0.1:3000/api/settings")))
        .status
    ).toBe(401);
    expect(
      (
        await settingsPut(
          makeRequest("http://127.0.0.1:3000/api/settings", {
            method: "PUT",
            body: {},
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await testConnectionPost(
          makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
            method: "POST",
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await testModelPost(
          makeRequest("http://127.0.0.1:3000/api/settings/test-model", {
            method: "POST",
            body: { modelId: "gpt-4.1" },
          })
        )
      ).status
    ).toBe(401);

    // Origin salah -> 403
    expect(
      (
        await settingsPut(
          makeRequest("http://127.0.0.1:3000/api/settings", {
            method: "PUT",
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: {},
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await testConnectionPost(
          makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
            method: "POST",
            cookie: sessionCookie,
            origin: "https://evil.example",
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await testModelPost(
          makeRequest("http://127.0.0.1:3000/api/settings/test-model", {
            method: "POST",
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: { modelId: "gpt-4.1" },
          })
        )
      ).status
    ).toBe(403);
  });

  it("menyimpan API key terenkripsi, tidak pernah membocorkannya, mempertahankan saat kosong, menghapus dengan clearApiKey, dan mengosongkan cache model", async () => {
    const db = getDb();
    db.insert(modelsCache)
      .values({
        id: "old-model",
        label: "Old Model",
        fetched_at: new Date().toISOString(),
      })
      .run();

    // Simpan gateway + API key
    const saveRes = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          gateway: {
            name: "Gateway Lokal",
            baseUrl: "http://127.0.0.1:9999/v1///",
          },
          apiKey: SECRET_API_KEY,
        },
      })
    );
    expect(saveRes.status).toBe(200);
    const saveRaw = await saveRes.text();
    expect(saveRaw).not.toContain(SECRET_API_KEY);
    expect(saveRaw).not.toContain("apiKeyEnc");

    const saveJson = JSON.parse(saveRaw) as {
      gateway: {
        name: string;
        baseUrl: string;
        hasApiKey: boolean;
        apiKeyLast4: string | null;
      };
    };
    expect(saveJson.gateway.name).toBe("Gateway Lokal");
    expect(saveJson.gateway.baseUrl).toBe("http://127.0.0.1:9999/v1");
    expect(saveJson.gateway.hasApiKey).toBe(true);
    expect(saveJson.gateway.apiKeyLast4).toBe("9876");

    // Cache model harus dikosongkan
    expect(db.select().from(modelsCache).all()).toHaveLength(0);

    // Pastikan DB menyimpan ciphertext AES-256-GCM (bukan plaintext)
    const rawRow = db
      .select()
      .from(settings)
      .where(eq(settings.key, "gateway"))
      .get();
    expect(rawRow).toBeDefined();
    expect(rawRow!.value_json).not.toContain(SECRET_API_KEY);
    const parsedStored = JSON.parse(rawRow!.value_json) as {
      apiKeyEnc: string;
    };
    expect(parsedStored.apiKeyEnc.split(".")).toHaveLength(3);
    expect(decryptSecret(parsedStored.apiKeyEnc)).toBe(SECRET_API_KEY);

    // GET /api/settings tidak pernah memuat API key di seluruh body
    const getRes = await settingsGet(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        cookie: sessionCookie,
      })
    );
    expect(getRes.status).toBe(200);
    const getRaw = await getRes.text();
    expect(getRaw).not.toContain(SECRET_API_KEY);
    expect(getRaw).not.toContain(parsedStored.apiKeyEnc);
    expect(getRaw).not.toContain("apiKeyEnc");

    // Edit nama dengan apiKey kosong -> key lama dipertahankan
    const keepRes = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          gateway: { name: "Gateway Baru" },
          apiKey: "",
        },
      })
    );
    expect(keepRes.status).toBe(200);
    const keepJson = (await keepRes.json()) as {
      gateway: { name: string; hasApiKey: boolean; apiKeyLast4: string | null };
    };
    expect(keepJson.gateway.name).toBe("Gateway Baru");
    expect(keepJson.gateway.hasApiKey).toBe(true);
    expect(keepJson.gateway.apiKeyLast4).toBe("9876");

    // Hapus key dengan clearApiKey: true -> cache kembali dibersihkan
    db.insert(modelsCache)
      .values({
        id: "cached-model",
        label: "Cached",
        fetched_at: new Date().toISOString(),
      })
      .run();

    const clearRes = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: { clearApiKey: true },
      })
    );
    expect(clearRes.status).toBe(200);
    const clearJson = (await clearRes.json()) as {
      gateway: { hasApiKey: boolean; apiKeyLast4: string | null };
    };
    expect(clearJson.gateway.hasApiKey).toBe(false);
    expect(clearJson.gateway.apiKeyLast4).toBeNull();
    expect(db.select().from(modelsCache).all()).toHaveLength(0);
  });

  it("memvalidasi rentang Umum (422) dan menyimpan nilai valid segera", async () => {
    const invalidFrame = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: { general: { frameCount: 30 } },
      })
    );
    expect(invalidFrame.status).toBe(422);
    const frameJson = (await invalidFrame.json()) as {
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    expect(frameJson.error.code).toBe("VALIDATION");
    expect(frameJson.error.fieldErrors?.["general.frameCount"]?.[0]).toContain(
      "4"
    );

    const invalidBudget = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: { general: { contextBudget: 1000 } },
      })
    );
    expect(invalidBudget.status).toBe(422);
    const budgetJson = (await invalidBudget.json()) as {
      error: { fieldErrors?: Record<string, string[]> };
    };
    expect(
      budgetJson.error.fieldErrors?.["general.contextBudget"]?.[0]
    ).toContain("4000");

    const updateRes = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          general: {
            speechLang: "en-US",
            transcriptionModel: "whisper-1",
            frameCount: 16,
            contextBudget: 64000,
            autoReview: false,
            showCost: true,
          },
        },
      })
    );
    expect(updateRes.status).toBe(200);

    const getRes = await settingsGet(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        cookie: sessionCookie,
      })
    );
    const getJson = (await getRes.json()) as {
      general: {
        speechLang: string;
        transcriptionModel: string;
        frameCount: number;
        contextBudget: number;
        autoReview: boolean;
        showCost: boolean;
      };
    };
    expect(getJson.general).toEqual({
      speechLang: "en-US",
      transcriptionModel: "whisper-1",
      frameCount: 16,
      contextBudget: 64000,
      autoReview: false,
      showCost: true,
    });
  });

  it("menangani seluruh skenario tes koneksi dan tes model dengan pesan spesifik", async () => {
    const captured: { auth?: string; modelBody: Record<string, unknown> | null } = {
      modelBody: null,
    };
    let mode: "ok" | "401" | "403" | "404" | "html" | "model-error-echo" = "ok";

    const mock = await startMockServer((req, res) => {
      captured.auth = req.headers.authorization;
      if (mode === "401") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: `Bad key ${SECRET_API_KEY}` } }));
        return;
      }
      if (mode === "403") {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Forbidden" } }));
        return;
      }
      if (mode === "404") {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("Not found");
        return;
      }
      if (mode === "html") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html><body>Bukan JSON</body></html>");
        return;
      }

      if (req.url === "/v1/models" && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            object: "list",
            data: [{ id: "gpt-4.1" }, { id: "claude-sonnet" }],
          })
        );
        return;
      }

      if (req.url === "/v1/chat/completions" && req.method === "POST") {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          captured.modelBody = JSON.parse(
            Buffer.concat(chunks).toString("utf8")
          ) as Record<string, unknown>;
          if (mode === "model-error-echo") {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(
              JSON.stringify({
                error: { message: `Rejected ${SECRET_API_KEY}` },
              })
            );
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              id: "chat-1",
              choices: [{ message: { role: "assistant", content: "OK" } }],
            })
          );
        });
        return;
      }

      res.writeHead(404);
      res.end("unknown");
    });
    serversToClose.push(mock.close);

    // Simpan gateway ke mock server
    await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          gateway: { name: "Mock", baseUrl: `${mock.baseUrl}/v1` },
          apiKey: SECRET_API_KEY,
        },
      })
    );

    // 1. Sukses
    const okRes = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true, modelCount: 2 });
    expect(captured.auth).toBe(`Bearer ${SECRET_API_KEY}`);

    // 2. URL tidak valid (422)
    const badUrlRes = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
        body: { baseUrl: "tidak-valid" },
      })
    );
    expect(badUrlRes.status).toBe(422);

    // 3. 401
    mode = "401";
    const err401 = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(err401.status).toBe(502);
    const text401 = await err401.text();
    expect(text401).toContain("401");
    expect(text401).not.toContain(SECRET_API_KEY);

    // 4. 403
    mode = "403";
    const err403 = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(err403.status).toBe(502);
    expect(await err403.text()).toContain("403");

    // 5. 404 dengan saran /v1
    mode = "404";
    const err404 = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(err404.status).toBe(502);
    expect(await err404.text()).toContain("/v1");

    // 6. Respons bukan JSON
    mode = "html";
    const errHtml = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(errHtml.status).toBe(502);
    expect((await errHtml.json()).error.message).toContain("bukan JSON");

    // 7. Pastikan API key tersimpan TIDAK terkirim ke host draft berbeda
    const otherMock = await startMockServer((req, res) => {
      captured.auth = req.headers.authorization;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [] }));
    });
    serversToClose.push(otherMock.close);
    captured.auth = "sentinel";
    const otherRes = await testConnectionPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-connection", {
        method: "POST",
        cookie: sessionCookie,
        body: { baseUrl: `${otherMock.baseUrl}/v1` },
      })
    );
    expect(otherRes.status).toBe(200);
    expect(captured.auth).toBeUndefined();

    // 8. Tes model sukses dengan max_tokens: 5
    mode = "ok";
    const modelRes = await testModelPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-model", {
        method: "POST",
        cookie: sessionCookie,
        body: { modelId: "gpt-4.1" },
      })
    );
    expect(modelRes.status).toBe(200);
    const modelJson = (await modelRes.json()) as {
      ok: boolean;
      latencyMs: number;
      modelId: string;
    };
    expect(modelJson.ok).toBe(true);
    expect(modelJson.modelId).toBe("gpt-4.1");
    expect(typeof modelJson.latencyMs).toBe("number");
    expect(captured.modelBody?.max_tokens).toBe(5);

    // 9. Tes model error yang memantulkan API key harus diredaksi
    mode = "model-error-echo";
    const modelErrRes = await testModelPost(
      makeRequest("http://127.0.0.1:3000/api/settings/test-model", {
        method: "POST",
        cookie: sessionCookie,
        body: { modelId: "gpt-4.1" },
      })
    );
    expect(modelErrRes.status).toBe(502);
    const modelErrText = await modelErrRes.text();
    expect(modelErrText).not.toContain(SECRET_API_KEY);
    expect(modelErrText).toContain("[REDACTED]");

    // 10. Host tidak terjangkau
    const closedServer = await startMockServer((_req, res) => {
      res.end("ok");
    });
    const deadBaseUrl = closedServer.baseUrl;
    await closedServer.close();
    const unreachable = await testGatewayConnection({
      baseUrl: `${deadBaseUrl}/v1`,
      apiKey: null,
      timeoutMs: 2000,
    });
    expect(unreachable.ok).toBe(false);
    if (!unreachable.ok) {
      expect(unreachable.message).toContain("Host tidak terjangkau");
    }

    // 11. Timeout
    const slowMock = await startMockServer(() => {
      // sengaja tidak membalas
    });
    serversToClose.push(slowMock.close);
    const timedOut = await testGatewayConnection({
      baseUrl: `${slowMock.baseUrl}/v1`,
      apiKey: null,
      timeoutMs: 120,
    });
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.message).toContain("Timeout");
    }
  });
});
