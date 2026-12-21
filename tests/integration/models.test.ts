import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { PUT as modelPut } from "@/app/api/models/[id]/route";
import { POST as modelsRefreshPost } from "@/app/api/models/refresh/route";
import { GET as modelsGet } from "@/app/api/models/route";
import { GET as settingsGet, PUT as settingsPut } from "@/app/api/settings/route";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb } from "@/server/db/client";
import type { ModelRecord, ModelsListResponse } from "@/types/models";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const SECRET_API_KEY = "sk-models-integration-rahasia-4321";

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

function buildFortyModels() {
  return Array.from({ length: 40 }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    if (index === 0) {
      return {
        id: "openai/gpt-4o",
        name: "GPT-4o Vision",
        architecture: { input_modalities: ["text", "image"] },
      };
    }
    if (index === 1) {
      return {
        id: "model-teks-override",
        name: "Model Teks Override",
        architecture: { input_modalities: ["text"] },
      };
    }
    if (index === 2) {
      return {
        id: "model-akan-hilang",
        name: "Model Akan Hilang",
        capabilities: ["vision"],
      };
    }
    return {
      id: `provider/model-${number}`,
      name: `Model ${number}`,
      ...(index % 5 === 0
        ? { modalities: { input: ["text", "image"], output: ["text"] } }
        : {}),
    };
  });
}

describe("integrasi daftar model, kemampuan manual, ketersediaan, dan fallback cache", () => {
  let dataDir = "";
  let sessionCookie = "";
  const serversToClose: Array<() => Promise<void>> = [];
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-models-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "models-integration-secret-at-least-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-models-123", confirm: "password-models-123" },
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

  it("mewajibkan sesi, Origin valid, dan gateway terkonfigurasi", async () => {
    expect(
      (await modelsGet(makeRequest("http://127.0.0.1:3000/api/models"))).status
    ).toBe(401);
    expect(
      (
        await modelsRefreshPost(
          makeRequest("http://127.0.0.1:3000/api/models/refresh", {
            method: "POST",
          })
        )
      ).status
    ).toBe(401);
    expect(
      (
        await modelPut(
          makeRequest("http://127.0.0.1:3000/api/models/m1", {
            method: "PUT",
            body: { supportsImage: true },
          }),
          { params: Promise.resolve({ id: "m1" }) }
        )
      ).status
    ).toBe(401);

    // Origin salah -> 403
    expect(
      (
        await modelsRefreshPost(
          makeRequest("http://127.0.0.1:3000/api/models/refresh", {
            method: "POST",
            cookie: sessionCookie,
            origin: "https://evil.example",
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await modelPut(
          makeRequest("http://127.0.0.1:3000/api/models/m1", {
            method: "PUT",
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: { supportsImage: true },
          }),
          { params: Promise.resolve({ id: "m1" }) }
        )
      ).status
    ).toBe(403);

    // Gateway belum diatur -> 409 GATEWAY_NOT_CONFIGURED
    const noGwRes = await modelsGet(
      makeRequest("http://127.0.0.1:3000/api/models", {
        cookie: sessionCookie,
      })
    );
    expect(noGwRes.status).toBe(409);
    const noGwJson = (await noGwRes.json()) as { error: { code: string } };
    expect(noGwJson.error.code).toBe("GATEWAY_NOT_CONFIGURED");
  });

  it("mengambil 40 model, menjaga override manual dan harga saat refresh, menandai model hilang tidak tersedia, dan mengembalikan cache dengan peringatan saat gateway gagal", async () => {
    let gatewayMode: "initial-40" | "missing-one" | "fail-500" = "initial-40";
    let fetchCount = 0;

    const mock = await startMockServer((req, res) => {
      if (req.url === "/v1/models" && req.method === "GET") {
        fetchCount += 1;
        if (gatewayMode === "fail-500") {
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: `Fail ${SECRET_API_KEY}` } }));
          return;
        }
        const all = buildFortyModels();
        const data =
          gatewayMode === "missing-one"
            ? all.filter((item) => item.id !== "model-akan-hilang")
            : all;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ object: "list", data }));
        return;
      }
      res.writeHead(404);
      res.end("not found");
    });
    serversToClose.push(mock.close);

    // Simpan konfigurasi gateway
    const gwSave = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          gateway: { name: "Mock", baseUrl: `${mock.baseUrl}/v1` },
          apiKey: SECRET_API_KEY,
        },
      })
    );
    expect(gwSave.status).toBe(200);

    // 1. GET pertama saat cache kosong -> fetch dari gateway (fromCache: false, 40 model)
    const firstGet = await modelsGet(
      makeRequest("http://127.0.0.1:3000/api/models", { cookie: sessionCookie })
    );
    expect(firstGet.status).toBe(200);
    const firstJson = (await firstGet.json()) as ModelsListResponse;
    expect(firstJson.fromCache).toBe(false);
    expect(firstJson.models).toHaveLength(40);
    expect(fetchCount).toBe(1);

    const gpt4o = firstJson.models.find((m) => m.id === "openai/gpt-4o");
    expect(gpt4o?.supportsImage).toBe(true);
    expect(gpt4o?.capabilitySource).toBe("auto");

    const textOnly = firstJson.models.find((m) => m.id === "model-teks-override");
    expect(textOnly?.supportsImage).toBe(false);
    expect(textOnly?.capabilitySource).toBe("auto");

    // 2. GET kedua -> dari cache tanpa memanggil gateway
    const secondGet = await modelsGet(
      makeRequest("http://127.0.0.1:3000/api/models", { cookie: sessionCookie })
    );
    expect(secondGet.status).toBe(200);
    const secondJson = (await secondGet.json()) as ModelsListResponse;
    expect(secondJson.fromCache).toBe(true);
    expect(secondJson.models).toHaveLength(40);
    expect(fetchCount).toBe(1);

    // 3. Ubah manual kemampuan gambar + harga pada model ber-slash dan model teks
    const putOverride = await modelPut(
      makeRequest("http://127.0.0.1:3000/api/models/model-teks-override", {
        method: "PUT",
        cookie: sessionCookie,
        body: { supportsImage: true, priceIn: 1.25, priceOut: 4.5 },
      }),
      { params: Promise.resolve({ id: "model-teks-override" }) }
    );
    expect(putOverride.status).toBe(200);
    const putOverrideJson = (await putOverride.json()) as { model: ModelRecord };
    expect(putOverrideJson.model.supportsImage).toBe(true);
    expect(putOverrideJson.model.capabilitySource).toBe("manual");
    expect(putOverrideJson.model.priceIn).toBe(1.25);
    expect(putOverrideJson.model.priceOut).toBe(4.5);

    const putSlash = await modelPut(
      makeRequest("http://127.0.0.1:3000/api/models/openai%2Fgpt-4o", {
        method: "PUT",
        cookie: sessionCookie,
        body: { supportsImage: false, priceIn: 2.5, priceOut: 10 },
      }),
      { params: Promise.resolve({ id: "openai%2Fgpt-4o" }) }
    );
    expect(putSlash.status).toBe(200);
    const putSlashJson = (await putSlash.json()) as { model: ModelRecord };
    expect(putSlashJson.model.id).toBe("openai/gpt-4o");
    expect(putSlashJson.model.supportsImage).toBe(false);
    expect(putSlashJson.model.capabilitySource).toBe("manual");

    // 4. Validasi harga negatif -> 422, model tidak ada -> 404
    const badPrice = await modelPut(
      makeRequest("http://127.0.0.1:3000/api/models/model-teks-override", {
        method: "PUT",
        cookie: sessionCookie,
        body: { priceIn: -5 },
      }),
      { params: Promise.resolve({ id: "model-teks-override" }) }
    );
    expect(badPrice.status).toBe(422);

    const missingModelPut = await modelPut(
      makeRequest("http://127.0.0.1:3000/api/models/tidak-ada", {
        method: "PUT",
        cookie: sessionCookie,
        body: { supportsImage: true },
      }),
      { params: Promise.resolve({ id: "tidak-ada" }) }
    );
    expect(missingModelPut.status).toBe(404);

    // 5. Simpan default_model_id di settings
    const setDefault = await settingsPut(
      makeRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: { defaultModelId: "model-teks-override" },
      })
    );
    expect(setDefault.status).toBe(200);

    // 6. Refresh ketika satu model hilang dari gateway
    gatewayMode = "missing-one";
    const refreshRes = await modelsRefreshPost(
      makeRequest("http://127.0.0.1:3000/api/models/refresh", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(refreshRes.status).toBe(200);
    const refreshJson = (await refreshRes.json()) as ModelsListResponse;
    expect(refreshJson.fromCache).toBe(false);
    expect(refreshJson.models).toHaveLength(40);
    expect(refreshJson.defaultModelId).toBe("model-teks-override");

    // Pilihan manual dan harga tetap bertahan setelah refresh
    const afterOverride = refreshJson.models.find(
      (m) => m.id === "model-teks-override"
    );
    expect(afterOverride?.supportsImage).toBe(true);
    expect(afterOverride?.capabilitySource).toBe("manual");
    expect(afterOverride?.priceIn).toBe(1.25);
    expect(afterOverride?.priceOut).toBe(4.5);
    expect(afterOverride?.available).toBe(true);

    const afterSlash = refreshJson.models.find((m) => m.id === "openai/gpt-4o");
    expect(afterSlash?.supportsImage).toBe(false);
    expect(afterSlash?.capabilitySource).toBe("manual");

    // Model yang hilang tetap ada dengan available = false
    const disappeared = refreshJson.models.find(
      (m) => m.id === "model-akan-hilang"
    );
    expect(disappeared).toBeDefined();
    expect(disappeared?.available).toBe(false);

    // 7. Refresh gagal -> mengembalikan cache dengan warning dan tanpa API key
    gatewayMode = "fail-500";
    const failRefresh = await modelsRefreshPost(
      makeRequest("http://127.0.0.1:3000/api/models/refresh", {
        method: "POST",
        cookie: sessionCookie,
      })
    );
    expect(failRefresh.status).toBe(200);
    const failRaw = await failRefresh.text();
    expect(failRaw).not.toContain(SECRET_API_KEY);
    const failJson = JSON.parse(failRaw) as ModelsListResponse;
    expect(failJson.fromCache).toBe(true);
    expect(failJson.models).toHaveLength(40);
    expect(failJson.warning).toBeTruthy();

    // Pastikan default_model_id tersimpan di settings
    const settingsRes = await settingsGet(
      makeRequest("http://127.0.0.1:3000/api/settings", { cookie: sessionCookie })
    );
    const settingsJson = (await settingsRes.json()) as {
      defaultModelId: string | null;
    };
    expect(settingsJson.defaultModelId).toBe("model-teks-override");
  });
});
