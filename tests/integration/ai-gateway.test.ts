import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  generateStructuredFromGateway,
  generateTextFromGateway,
  streamTextFromGateway,
} from "@/server/ai/gateway";
import {
  acquireProjectRun,
  cancelProjectRun,
  finishProjectRun,
} from "@/server/ai/runs";
import {
  AiGatewayError,
  routerResultSchema,
  RunAbortedError,
} from "@/server/ai/schemas";
import { closeDb, getDb } from "@/server/db/client";
import { aiRuns, projects } from "@/server/db/schema";
import { getStoredGatewaySettings, updateSettings } from "@/server/db/settings";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");
const SECRET_API_KEY = "sk-mock-secret-value-5544";

interface StartedMockGateway {
  baseUrl: string;
  controlUrl: string;
  process: ChildProcessByStdio<null, Readable, Readable>;
  close: () => Promise<void>;
  reset: (scenario?: string) => Promise<void>;
  getStats: () => Promise<{
    requests: number;
    activeRequests: number;
    abortedRequests: number;
    chatRequests: number;
    invalidThenValidAttempt: number;
    alwaysInvalidAttempt: number;
    lastAuthHeader: string | null;
    requestLog: Array<{
      scenario: string;
      role: string;
      stream: boolean;
      responseFormat: string | null;
    }>;
  }>;
}

async function startMockGateway(
  scenario = "normal"
): Promise<StartedMockGateway> {
  const child = spawn(
    process.execPath,
    [MOCK_GATEWAY_SCRIPT, "--port", "0", "--host", "127.0.0.1", "--scenario", scenario],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const baseUrl = await new Promise<string>((resolve, reject) => {
    let buffer = "";
    const timer = setTimeout(() => {
      reject(new Error("Timeout menunggu mock-gateway.mjs siap"));
    }, 5000);

    child.stdout.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const parsed = JSON.parse(trimmed) as { baseUrl?: string };
          if (parsed.baseUrl) {
            clearTimeout(timer);
            resolve(parsed.baseUrl);
            return;
          }
        } catch {
          // Tunggu baris JSON lengkap.
        }
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
    });

    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`mock-gateway keluar lebih awal (code ${code}): ${buffer}`));
    });
  });

  const controlUrl = baseUrl.replace(/\/v1$/, "");

  return {
    baseUrl,
    controlUrl,
    process: child,
    async reset(nextScenario?: string) {
      await fetch(`${controlUrl}/__mock/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextScenario ? { scenario: nextScenario } : {}),
      });
    },
    async getStats() {
      const res = await fetch(`${controlUrl}/__mock/stats`);
      return (await res.json()) as Awaited<ReturnType<StartedMockGateway["getStats"]>>;
    },
    close() {
      return new Promise<void>((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
      });
    },
  };
}

describe("integrasi klien gateway AI dengan scripts/mock-gateway.mjs", () => {
  let dataDir = "";
  let mock: StartedMockGateway | null = null;
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-ai-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "ai-gateway-integration-secret-32-chars-min";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    mock = await startMockGateway("normal");
    const db = getDb();
    updateSettings(db, {
      gateway: { name: "Mock Gateway", baseUrl: mock.baseUrl },
      apiKey: SECRET_API_KEY,
    });

    const now = new Date().toISOString();
    db.insert(projects)
      .values({
        id: "proj-int-1",
        title: "Proyek Integrasi AI",
        stage: "analisis",
        created_at: now,
        updated_at: now,
      })
      .run();
  });

  afterEach(async () => {
    if (mock) {
      await mock.close();
      mock = null;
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
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("melayani /v1/models dan /v1/audio/transcriptions pada mock gateway", async () => {
    const modelsRes = await fetch(`${mock!.baseUrl}/models`);
    expect(modelsRes.status).toBe(200);
    const modelsJson = (await modelsRes.json()) as { data: Array<{ id: string }> };
    expect(modelsJson.data.length).toBeGreaterThanOrEqual(2);

    const form = new FormData();
    form.append("file", new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" }), "a.webm");
    form.append("model", "whisper-1");
    const txRes = await fetch(`${mock!.baseUrl}/audio/transcriptions`, {
      method: "POST",
      body: form,
    });
    expect(txRes.status).toBe(200);
    const txJson = (await txRes.json()) as { text: string };
    expect(txJson.text).toContain("gateway tiruan");
  });

  it("mendukung teks non-stream, streaming normal, fallback estimasi token, dan deteksi terpotong", async () => {
    const db = getDb();

    // Normal non-stream
    const textRes = await generateTextFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      system: "Kamu adalah Analis.",
      messages: [{ role: "user", content: "Saya mau bikin aplikasi catatan." }],
    });
    expect(textRes.truncated).toBe(false);
    expect(textRes.finishReason).toBe("stop");
    expect(textRes.usage.estimated).toBe(false);
    expect(textRes.usage.tokensIn).toBeGreaterThan(0);

    const stats = await mock!.getStats();
    expect(stats.lastAuthHeader).toBe(`Bearer ${SECRET_API_KEY}`);

    // Normal stream
    const deltas: string[] = [];
    const streamRes = await streamTextFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      system: "Kamu adalah Analis.",
      messages: [{ role: "user", content: "Halo" }],
      onDelta: (text) => {
        deltas.push(text);
      },
    });
    expect(deltas.length).toBeGreaterThanOrEqual(1);
    expect(streamRes.text).toBe(deltas.join(""));
    expect(streamRes.truncated).toBe(false);
    expect(streamRes.usage.estimated).toBe(false);

    // No-usage -> gpt-tokenizer fallback
    await mock!.reset("no-usage");
    const noUsageRes = await generateTextFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      messages: [{ role: "user", content: "Tes tanpa usage" }],
    });
    expect(noUsageRes.usage.estimated).toBe(true);
    expect(noUsageRes.usage.tokensIn).toBeGreaterThan(0);
    expect(noUsageRes.usage.tokensOut).toBeGreaterThan(0);

    // Truncated (finish_reason = length) non-stream dan stream
    await mock!.reset("truncated");
    const truncNonStream = await generateTextFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      messages: [{ role: "user", content: "Buat dokumen" }],
    });
    expect(truncNonStream.finishReason).toBe("length");
    expect(truncNonStream.truncated).toBe(true);

    const truncStream = await streamTextFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      messages: [{ role: "user", content: "Buat dokumen" }],
      onDelta: () => {},
    });
    expect(truncStream.finishReason).toBe("length");
    expect(truncStream.truncated).toBe(true);
  });

  it("memperbaiki otomatis JSON berpagar kode dengan satu field hilang hingga valid", async () => {
    const db = getDb();
    await mock!.reset("invalid-then-valid");

    const result = await generateStructuredFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      system: "Kamu adalah Router [ROLE:router] [SCENARIO:invalid-then-valid]",
      messages: [{ role: "user", content: "oke lanjut" }],
      schema: routerResultSchema,
    });

    expect(result.data).toEqual({
      intent: "proceed",
      reason: "Hasil perbaikan otomatis valid.",
    });
    expect(result.modeUsed).toBe("prompted");
    expect(result.attempts).toBe(2);

    const stats = await mock!.getStats();
    expect(stats.invalidThenValidAttempt).toBe(2);
    expect(getStoredGatewaySettings(db).structuredOutput).toBe("prompted");
  });

  it("mengembalikan OUTPUT_INCOMPLETE (502) setelah tiga kegagalan JSON berturut-turut", async () => {
    const db = getDb();
    await mock!.reset("always-invalid");

    let caught: unknown;
    try {
      await generateStructuredFromGateway({
        db,
        modelId: "mock-gpt-4.1",
        system: "Kamu adalah Router [ROLE:router] [SCENARIO:always-invalid]",
        messages: [{ role: "user", content: "oke lanjut" }],
        schema: routerResultSchema,
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AiGatewayError);
    expect((caught as AiGatewayError).code).toBe("OUTPUT_INCOMPLETE");
    expect((caught as AiGatewayError).status).toBe(502);

    const stats = await mock!.getStats();
    expect(stats.alwaysInvalidAttempt).toBe(3);
  });

  it("jatuh dari native ke prompted dan menyimpan structuredOutput di settings.gateway bila json_schema ditolak", async () => {
    const db = getDb();
    expect(getStoredGatewaySettings(db).structuredOutput).toBe("unknown");

    await mock!.reset("reject-structured-output");
    const first = await generateStructuredFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      system: "Kamu adalah Router [ROLE:router]",
      messages: [{ role: "user", content: "lanjut" }],
      schema: routerResultSchema,
    });
    expect(first.data.intent).toBe("proceed");
    expect(first.modeUsed).toBe("prompted");
    expect(getStoredGatewaySettings(db).structuredOutput).toBe("prompted");

    // Panggilan kedua harus langsung memakai mode prompted tanpa mengirim json_schema.
    await mock!.reset("reject-structured-output");
    const second = await generateStructuredFromGateway({
      db,
      modelId: "mock-gpt-4.1",
      system: "Kamu adalah Router [ROLE:router]",
      messages: [{ role: "user", content: "lanjut" }],
      schema: routerResultSchema,
    });
    expect(second.data.intent).toBe("proceed");
    const stats = await mock!.getStats();
    expect(stats.requestLog.every((item) => item.responseFormat !== "json_schema")).toBe(
      true
    );
  });

  it("menangani 401 dan timeout tanpa membocorkan API key atau mengubah structuredOutput", async () => {
    const db = getDb();

    await mock!.reset("error-401");
    let err401: unknown;
    try {
      await generateStructuredFromGateway({
        db,
        modelId: "mock-gpt-4.1",
        messages: [{ role: "user", content: "tes" }],
        schema: routerResultSchema,
      });
    } catch (error) {
      err401 = error;
    }
    expect(err401).toBeInstanceOf(AiGatewayError);
    expect((err401 as AiGatewayError).code).toBe("GATEWAY_ERROR");
    expect((err401 as AiGatewayError).status).toBe(502);
    expect((err401 as AiGatewayError).message).toContain("401");
    expect((err401 as AiGatewayError).message).not.toContain(SECRET_API_KEY);
    expect(getStoredGatewaySettings(db).structuredOutput).toBe("unknown");

    await mock!.reset("timeout");
    let errTimeout: unknown;
    try {
      await generateTextFromGateway({
        db,
        modelId: "mock-gpt-4.1",
        messages: [{ role: "user", content: "tes" }],
        timeoutMs: 120,
      });
    } catch (error) {
      errTimeout = error;
    }
    expect(errTimeout).toBeInstanceOf(AiGatewayError);
    expect((errTimeout as AiGatewayError).message).toContain("Timeout");
    expect(getStoredGatewaySettings(db).structuredOutput).toBe("unknown");
  });

  it("menghentikan permintaan slow-stream ke gateway saat dibatalkan dan menolak run kedua (409)", async () => {
    const db = getDb();
    await mock!.reset("slow-stream");

    const run = acquireProjectRun(db, {
      projectId: "proj-int-1",
      role: "analis",
      stage: "analisis",
      modelId: "mock-gpt-4.1",
    });

    // Run kedua pada proyek yang sama harus dibalas 409 RUN_IN_PROGRESS.
    let conflict: unknown;
    try {
      acquireProjectRun(db, {
        projectId: "proj-int-1",
        role: "analis",
        stage: "analisis",
        modelId: "mock-gpt-4.1",
      });
    } catch (error) {
      conflict = error;
    }
    expect(conflict).toBeInstanceOf(AiGatewayError);
    expect((conflict as AiGatewayError).code).toBe("RUN_IN_PROGRESS");
    expect((conflict as AiGatewayError).status).toBe(409);

    let receivedChunks = 0;
    let caughtAbort: unknown;
    try {
      await streamTextFromGateway({
        db,
        modelId: "mock-gpt-4.1",
        messages: [{ role: "user", content: "streaming lambat" }],
        abortSignal: run.abortController.signal,
        onDelta: () => {
          receivedChunks += 1;
          if (receivedChunks === 1) {
            cancelProjectRun("proj-int-1");
          }
        },
      });
    } catch (error) {
      caughtAbort = error;
    } finally {
      finishProjectRun(db, run, {
        status: "dibatalkan",
        usage: { tokensIn: 10, tokensOut: 5, estimated: true },
        errorCode: "ABORTED",
      });
    }

    expect(caughtAbort).toBeInstanceOf(RunAbortedError);
    expect(receivedChunks).toBe(1);

    // Beri jeda singkat agar server HTTP selesai mencatat event close/abort.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const stats = await mock!.getStats();
    expect(stats.abortedRequests).toBeGreaterThanOrEqual(1);

    const savedRun = db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.id, run.id))
      .get();
    expect(savedRun?.status).toBe("dibatalkan");

    const proj = db
      .select()
      .from(projects)
      .where(eq(projects.id, "proj-int-1"))
      .get();
    expect(proj?.running_run_id).toBeNull();
  });
});
