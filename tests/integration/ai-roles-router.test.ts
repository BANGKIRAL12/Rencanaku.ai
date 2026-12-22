import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  classifyUserIntent,
  ROUTER_MAX_OUTPUT_TOKENS,
  summarizeConversationWithGateway,
} from "@/server/ai/roles";
import { closeDb, getDb } from "@/server/db/client";
import { updateSettings } from "@/server/db/settings";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");

interface StartedMockGateway {
  baseUrl: string;
  controlUrl: string;
  process: ChildProcessByStdio<null, Readable, Readable>;
  close: () => Promise<void>;
  getStats: () => Promise<{
    lastRequestBody: Record<string, unknown> | null;
    requestLog: Array<{ role: string; scenario: string }>;
  }>;
}

async function startMockGateway(scenario = "normal"): Promise<StartedMockGateway> {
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
      for (const line of buffer.split("\n")) {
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
    async getStats() {
      const res = await fetch(`${controlUrl}/__mock/stats`);
      return (await res.json()) as {
        lastRequestBody: Record<string, unknown> | null;
        requestLog: Array<{ role: string; scenario: string }>;
      };
    },
    close() {
      return new Promise<void>((resolve) => {
        if (child.killed || child.exitCode !== null) {
          resolve();
          return;
        }
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
      });
    },
  };
}

describe("Router & Peringkas roles with mock gateway (FR-35)", () => {
  let tempDir: string;
  let originalDataDir: string | undefined;
  let gateway: StartedMockGateway;

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-roles-int-"));
    originalDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = tempDir;

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: tempDir },
      stdio: "pipe",
    });

    gateway = await startMockGateway("normal");
    const db = getDb();
    updateSettings(db, {
      gateway: { name: "Mock", baseUrl: gateway.baseUrl },
      apiKey: "sk-mock-router-test-1234",
    });
  });

  afterEach(async () => {
    await gateway.close();
    closeDb();
    if (originalDataDir === undefined) {
      delete process.env.DATA_DIR;
    } else {
      process.env.DATA_DIR = originalDataDir;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("classifies 'oke lanjut' as proceed with max 100 output tokens", async () => {
    const db = getDb();
    const res = await classifyUserIntent({
      db,
      modelId: "mock-gpt-4.1",
      currentStage: "analisis",
      userMessage: "oke lanjut",
    });

    expect(res.data.intent).toBe("proceed");

    const stats = await gateway.getStats();
    const maxTokensSent =
      stats.lastRequestBody?.max_tokens ??
      stats.lastRequestBody?.max_completion_tokens;
    expect(maxTokensSent).toBe(ROUTER_MAX_OUTPUT_TOKENS);
    expect(stats.requestLog.at(-1)?.role).toBe("router");
  });

  it("classifies 'kenapa tidak pakai Prisma?' as discuss with max 100 output tokens", async () => {
    const db = getDb();
    const res = await classifyUserIntent({
      db,
      modelId: "mock-gpt-4.1",
      currentStage: "analisis",
      userMessage: "kenapa tidak pakai Prisma?",
    });

    expect(res.data.intent).toBe("discuss");

    const stats = await gateway.getStats();
    const maxTokensSent =
      stats.lastRequestBody?.max_tokens ??
      stats.lastRequestBody?.max_completion_tokens;
    expect(maxTokensSent).toBe(ROUTER_MAX_OUTPUT_TOKENS);
    expect(stats.requestLog.at(-1)?.role).toBe("router_discuss");
  });

  it("classifies revision request as revise", async () => {
    const db = getDb();
    const res = await classifyUserIntent({
      db,
      modelId: "mock-gpt-4.1",
      currentStage: "fitur",
      userMessage: "revisi daftar fitur autentikasi",
    });

    expect(res.data.intent).toBe("revise");
  });

  it("summarizes conversation via peringkas role fixture", async () => {
    const db = getDb();
    const summary = await summarizeConversationWithGateway({
      db,
      modelId: "mock-gpt-4.1",
      transcript: "Pengguna (#1): Saya ingin aplikasi catatan lokal.",
    });

    expect(summary).toContain("Ringkasan percakapan");
  });
});
