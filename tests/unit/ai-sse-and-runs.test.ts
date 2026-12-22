import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  acquireProjectRun,
  calculateCostEstimate,
  cancelProjectRun,
  estimateMessagesTokens,
  estimateTextTokens,
  finishProjectRun,
  getActiveRunId,
} from "@/server/ai/runs";
import { AiGatewayError } from "@/server/ai/schemas";
import {
  createSseResponse,
  formatSseEvent,
  SSE_RESPONSE_HEADERS,
} from "@/server/ai/sse";
import { closeDb, getDb } from "@/server/db/client";
import { aiRuns, modelsCache, projects } from "@/server/db/schema";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");

describe("protokol SSE (PRD 9.4)", () => {
  it("memformat semua jenis event SSE dengan benar", () => {
    expect(formatSseEvent("meta", { runId: "r-1" })).toBe(
      'event: meta\ndata: {"runId":"r-1"}\n\n'
    );
    expect(formatSseEvent("delta", { text: "Halo" })).toBe(
      'event: delta\ndata: {"text":"Halo"}\n\n'
    );
    expect(
      formatSseEvent("card", {
        messageId: "m-1",
        cardType: "fitur",
        payload: { count: 2 },
      })
    ).toBe(
      'event: card\ndata: {"messageId":"m-1","cardType":"fitur","payload":{"count":2}}\n\n'
    );
    expect(
      formatSseEvent("progress", { step: 1, total: 3, label: "Menulis" })
    ).toBe(
      'event: progress\ndata: {"step":1,"total":3,"label":"Menulis"}\n\n'
    );
    expect(
      formatSseEvent("doc", {
        type: "prd",
        section: "Ringkasan",
        status: "selesai",
      })
    ).toBe(
      'event: doc\ndata: {"type":"prd","section":"Ringkasan","status":"selesai"}\n\n'
    );
    expect(
      formatSseEvent("usage", { in: 100, out: 50, estimated: false })
    ).toBe('event: usage\ndata: {"in":100,"out":50,"estimated":false}\n\n');
    expect(formatSseEvent("done", { messageId: "m-2" })).toBe(
      'event: done\ndata: {"messageId":"m-2"}\n\n'
    );
    expect(
      formatSseEvent("error", { code: "OUTPUT_INCOMPLETE", message: "Gagal" })
    ).toBe(
      'event: error\ndata: {"code":"OUTPUT_INCOMPLETE","message":"Gagal"}\n\n'
    );
  });

  it("menjamin aliran SSE selalu diakhiri done atau error", async () => {
    const okRes = createSseResponse(async (writer) => {
      writer.send("meta", { runId: "run-1" });
      writer.send("delta", { text: "abc" });
    });
    expect(okRes.headers.get("Content-Type")).toBe(
      SSE_RESPONSE_HEADERS["Content-Type"]
    );
    const okBody = await okRes.text();
    expect(okBody).toContain("event: meta");
    expect(okBody).toContain("event: delta");
    expect(okBody).toContain("event: done");

    const errRes = createSseResponse(async (writer) => {
      writer.send("meta", { runId: "run-2" });
      throw new AiGatewayError("RUN_IN_PROGRESS", "Sedang berjalan", 409);
    });
    const errBody = await errRes.text();
    expect(errBody).toContain("event: meta");
    expect(errBody).toContain('event: error\ndata: {"code":"RUN_IN_PROGRESS"');
    expect(errBody).not.toContain("event: done");
  });

  it("memicu AbortSignal ketika aliran SSE dibatalkan klien", async () => {
    let aborted = false;
    let cancelled = false;
    const response = createSseResponse(
      async (writer) => {
        writer.send("meta", { runId: "run-abort" });
        await new Promise<void>((resolve) => {
          writer.signal.addEventListener("abort", () => {
            aborted = true;
            resolve();
          });
        });
      },
      {
        onCancel: () => {
          cancelled = true;
        },
      }
    );

    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(aborted).toBe(true);
    expect(cancelled).toBe(true);
  });
});

describe("pencatatan ai_runs dan penguncian run per proyek", () => {
  let dataDir = "";
  const originalDataDir = process.env.DATA_DIR;

  beforeEach(() => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-runs-"));
    process.env.DATA_DIR = dataDir;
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
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it("memperkirakan token dan biaya dengan benar", () => {
    expect(estimateTextTokens("")).toBe(0);
    expect(estimateTextTokens("Halo dunia dari Rencanaku")).toBeGreaterThan(0);
    expect(
      estimateMessagesTokens("Sistem", [
        { role: "user", content: "Halo" },
        {
          role: "user",
          content: [{ type: "text", text: "Cek" }, { type: "image", image: "x" }],
        },
      ])
    ).toBeGreaterThan(256);

    const db = getDb();
    db.insert(modelsCache)
      .values({
        id: "priced-model",
        label: "Priced Model",
        price_in: 1,
        price_out: 3,
        fetched_at: new Date().toISOString(),
      })
      .run();

    const cost = calculateCostEstimate(db, "priced-model", 1_000_000, 1_000_000);
    expect(cost).toBe(4);
    expect(calculateCostEstimate(db, "unknown-model", 100, 100)).toBeNull();
  });

  it("mengunci satu run aktif (409), mencatat token, dan melepas kunci saat selesai", () => {
    const db = getDb();
    const now = new Date().toISOString();
    db.insert(projects)
      .values({
        id: "proj-1",
        title: "Proyek Uji",
        stage: "analisis",
        created_at: now,
        updated_at: now,
      })
      .run();

    expect(() =>
      acquireProjectRun(db, {
        projectId: "tidak-ada",
        role: "analis",
        stage: "analisis",
        modelId: "mock-gpt-4.1",
      })
    ).toThrowError(AiGatewayError);

    const run1 = acquireProjectRun(db, {
      projectId: "proj-1",
      role: "analis",
      stage: "analisis",
      modelId: "mock-gpt-4.1",
    });

    expect(getActiveRunId("proj-1")).toBe(run1.id);

    let caughtError: unknown;
    try {
      acquireProjectRun(db, {
        projectId: "proj-1",
        role: "analis",
        stage: "analisis",
        modelId: "mock-gpt-4.1",
      });
    } catch (error) {
      caughtError = error;
    }
    expect(caughtError).toBeInstanceOf(AiGatewayError);
    expect((caughtError as AiGatewayError).code).toBe("RUN_IN_PROGRESS");
    expect((caughtError as AiGatewayError).status).toBe(409);

    expect(cancelProjectRun("proj-1")).toBe(true);
    expect(run1.abortController.signal.aborted).toBe(true);

    finishProjectRun(db, run1, {
      status: "dibatalkan",
      usage: { tokensIn: 120, tokensOut: 45, estimated: true },
      errorCode: "ABORTED",
    });

    expect(getActiveRunId("proj-1")).toBeNull();

    const savedRun = db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.id, run1.id))
      .get();
    expect(savedRun).toMatchObject({
      status: "dibatalkan",
      tokens_in: 120,
      tokens_out: 45,
      usage_estimated: 1,
      error_code: "ABORTED",
    });
    expect(savedRun?.finished_at).toBeTruthy();

    const projectAfter = db
      .select()
      .from(projects)
      .where(eq(projects.id, "proj-1"))
      .get();
    expect(projectAfter?.running_run_id).toBeNull();

    // Setelah dilepas, run baru dapat dimulai.
    const run2 = acquireProjectRun(db, {
      projectId: "proj-1",
      role: "router",
      stage: "analisis",
      modelId: "mock-gpt-4.1",
    });
    finishProjectRun(db, run2, {
      status: "selesai",
      usage: { tokensIn: 20, tokensOut: 10, estimated: false },
    });
    expect(getActiveRunId("proj-1")).toBeNull();
  });
});
