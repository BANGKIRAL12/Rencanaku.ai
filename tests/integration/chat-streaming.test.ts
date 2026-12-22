import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { POST as projectCreatePost } from "@/app/api/projects/route";
import { POST as chatPost } from "@/app/api/projects/[id]/chat/route";
import { POST as cancelRunPost } from "@/app/api/projects/[id]/runs/cancel/route";
import { parseSseBuffer, type ParsedSseEvent } from "@/lib/chat-transport";
import {
  AUTO_TITLE_MAX_WORDS,
  generateAndSaveProjectTitle,
} from "@/server/ai/chat";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { getProjectById, updateProject } from "@/server/db/projects";
import { aiRuns, messages, projects } from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");
const SECRET_API_KEY = "sk-chat-mock-secret-9988";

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
    signal?: AbortSignal;
  } = {}
): Request {
  const parsed = new URL(url);
  const method = options.method ?? "POST";
  const headers = new Headers();
  headers.set("host", parsed.host);
  headers.set("origin", options.origin ?? parsed.origin);
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }

  return new Request(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
}

function paramsFor(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

async function readAllSseEvents(response: Response): Promise<ParsedSseEvent[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events: ParsedSseEvent[] = [];

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseBuffer(buffer);
      buffer = parsed.rest;
      events.push(...parsed.events);
    }
    if (buffer.trim()) {
      const flushed = parseSseBuffer(`${buffer}\n\n`);
      events.push(...flushed.events);
    }
  } finally {
    reader.releaseLock();
  }

  return events;
}

describe("integrasi chat streaming, stop, retry, dan pembatalan", () => {
  let dataDir = "";
  let sessionCookie = "";
  let mock: StartedMockGateway | null = null;
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-chat-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "chat-streaming-integration-secret-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    mock = await startMockGateway("normal");
    updateSettings(getDb(), {
      gateway: { name: "Mock Gateway", baseUrl: mock.baseUrl },
      apiKey: SECRET_API_KEY,
    });

    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        body: { password: "password-chat-123", confirm: "password-chat-123" },
      })
    );
    expect(setupRes.status).toBe(201);
    sessionCookie = extractSessionCookie(setupRes);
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
    if (originalHost === undefined) {
      delete process.env.APP_HOST;
    } else {
      process.env.APP_HOST = originalHost;
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  async function createEmptyProject(title = "Proyek Chat Uji"): Promise<string> {
    const res = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
        body: { title },
      })
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { projectId: string };
    return json.projectId;
  }

  it("mewajibkan sesi dan memeriksa Origin pada endpoint chat dan cancel", async () => {
    const projectId = await createEmptyProject();

    expect(
      (
        await chatPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
            body: { text: "Halo", modelId: "mock-gpt-4.1" },
          }),
          paramsFor(projectId)
        )
      ).status
    ).toBe(401);

    expect(
      (
        await chatPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: { text: "Halo", modelId: "mock-gpt-4.1" },
          }),
          paramsFor(projectId)
        )
      ).status
    ).toBe(403);

    expect(
      (
        await cancelRunPost(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/runs/cancel`
          ),
          paramsFor(projectId)
        )
      ).status
    ).toBe(401);

    expect(
      (
        await cancelRunPost(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/runs/cancel`,
            {
              cookie: sessionCookie,
              origin: "https://evil.example",
            }
          ),
          paramsFor(projectId)
        )
      ).status
    ).toBe(403);
  });

  it("mengalirkan SSE normal (meta, delta, usage, done) dan menyimpan seq berurutan", async () => {
    const projectId = await createEmptyProject();

    const response = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Saya ingin aplikasi kasir", modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");

    const events = await readAllSseEvents(response);
    const names = events.map((ev) => ev.event);
    expect(names[0]).toBe("meta");
    expect(names).toContain("delta");
    expect(names).toContain("usage");
    expect(names[names.length - 1]).toBe("done");

    const doneData = JSON.parse(events[events.length - 1]!.data) as {
      messageId: string;
    };
    const deltaText = events
      .filter((ev) => ev.event === "delta")
      .map((ev) => (JSON.parse(ev.data) as { text: string }).text)
      .join("");

    const db = getDb();
    const rows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();

    expect(rows).toHaveLength(2);
    expect(rows[0]?.seq).toBe(1);
    expect(rows[0]?.role).toBe("user");
    expect(rows[0]?.content_md).toBe("Saya ingin aplikasi kasir");
    expect(rows[1]?.id).toBe(doneData.messageId);
    expect(rows[1]?.seq).toBe(2);
    expect(rows[1]?.role).toBe("assistant");
    expect(rows[1]?.content_md).toBe(deltaText);
    expect(rows[1]?.interrupted).toBe(0);

    const runs = db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.project_id, projectId))
      .all();
    expect(runs).toHaveLength(1);
    expect(runs[0]?.status).toBe("selesai");

    const project = getProjectById(db, projectId);
    expect(project?.running_run_id).toBeNull();
  });

  it("mendukung resume: true dari alur beranda tanpa menggandakan pesan pengguna", async () => {
    const createRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
        body: {
          text: "Aplikasi pencatat pengeluaran harian rumah tangga",
          attachmentIds: [],
          modelId: "mock-gpt-4.1",
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { projectId } = (await createRes.json()) as { projectId: string };

    const chatRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { resume: true, modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );
    expect(chatRes.status).toBe(200);

    const events = await readAllSseEvents(chatRes);
    expect(events[events.length - 1]?.event).toBe("done");

    const rows = getDb()
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();

    expect(rows).toHaveLength(2);
    expect(rows[0]?.role).toBe("user");
    expect(rows[0]?.seq).toBe(1);
    expect(rows[1]?.role).toBe("assistant");
    expect(rows[1]?.seq).toBe(2);
  });

  it("menghentikan slow-stream via POST /runs/cancel dalam <1 detik dan menyimpan label interrupted", async () => {
    const projectId = await createEmptyProject();
    await mock!.reset("slow-stream");

    const response = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Buat penjelasan panjang", modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );
    expect(response.status).toBe(200);

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const events: ParsedSseEvent[] = [];
    let stopRequestedAt = 0;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseBuffer(buffer);
      buffer = parsed.rest;
      events.push(...parsed.events);

      if (
        stopRequestedAt === 0 &&
        events.some((ev) => ev.event === "delta")
      ) {
        stopRequestedAt = Date.now();
        const cancelRes = await cancelRunPost(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/runs/cancel`,
            { cookie: sessionCookie }
          ),
          paramsFor(projectId)
        );
        expect(cancelRes.status).toBe(204);
      }
    }
    reader.releaseLock();

    expect(stopRequestedAt).toBeGreaterThan(0);
    expect(Date.now() - stopRequestedAt).toBeLessThan(1000);

    await new Promise((resolve) => setTimeout(resolve, 100));
    const stats = await mock!.getStats();
    expect(stats.abortedRequests).toBeGreaterThanOrEqual(1);

    const db = getDb();
    const rows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();

    expect(rows).toHaveLength(2);
    expect(rows[1]?.role).toBe("assistant");
    expect(rows[1]?.interrupted).toBe(1);

    const runs = db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.project_id, projectId))
      .all();
    expect(runs[0]?.status).toBe("dibatalkan");
    expect(getProjectById(db, projectId)?.running_run_id).toBeNull();
  });

  it("membatalkan run server saat koneksi klien terputus (AbortSignal)", async () => {
    const projectId = await createEmptyProject();
    await mock!.reset("slow-stream");

    const clientController = new AbortController();
    const response = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Tes putus koneksi", modelId: "mock-gpt-4.1" },
        signal: clientController.signal,
      }),
      paramsFor(projectId)
    );
    expect(response.status).toBe(200);

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseBuffer(buffer);
      buffer = parsed.rest;
      if (parsed.events.some((ev) => ev.event === "delta")) {
        clientController.abort();
        await reader.cancel().catch(() => {});
        break;
      }
    }
    reader.releaseLock();

    await new Promise((resolve) => setTimeout(resolve, 250));

    const stats = await mock!.getStats();
    expect(stats.abortedRequests).toBeGreaterThanOrEqual(1);

    const db = getDb();
    const runs = db
      .select()
      .from(aiRuns)
      .where(eq(aiRuns.project_id, projectId))
      .all();
    expect(runs[0]?.status).toBe("dibatalkan");
    expect(getProjectById(db, projectId)?.running_run_id).toBeNull();

    const rows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();
    expect(rows[1]?.interrupted).toBe(1);
  });

  it("menyimpan kartu error saat gateway gagal lalu menandai superseded saat Coba lagi", async () => {
    const projectId = await createEmptyProject();
    await mock!.reset("error-401");

    const failedRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Halo gagal", modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );
    expect(failedRes.status).toBe(200);
    const failedEvents = await readAllSseEvents(failedRes);
    const errorEvent = failedEvents.find((ev) => ev.event === "error");
    expect(errorEvent).toBeDefined();
    const errorJson = JSON.parse(errorEvent!.data) as {
      code: string;
      message: string;
    };
    expect(errorJson.code).toBe("GATEWAY_ERROR");
    expect(errorJson.message).not.toContain(SECRET_API_KEY);

    // Retry setelah gateway kembali normal
    await mock!.reset("normal");
    const retryRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { resume: true, modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );
    expect(retryRes.status).toBe(200);
    const retryEvents = await readAllSseEvents(retryRes);
    expect(retryEvents[retryEvents.length - 1]?.event).toBe("done");

    const rows = getDb()
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();

    expect(rows).toHaveLength(3);
    expect(rows[0]?.role).toBe("user");
    expect(rows[1]?.kind).toBe("card");
    expect(rows[1]?.card_type).toBe("error");
    expect(rows[1]?.superseded).toBe(1);
    expect(rows[2]?.role).toBe("assistant");
    expect(rows[2]?.kind).toBe("text");
    expect(rows[2]?.superseded).toBe(0);
  });

  it("menolak run kedua bersamaan dengan 409 RUN_IN_PROGRESS", async () => {
    const projectId = await createEmptyProject();
    await mock!.reset("slow-stream");

    const firstRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Run pertama", modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );
    expect(firstRes.status).toBe(200);

    const secondRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Run kedua", modelId: "mock-gpt-4.1" },
      }),
      paramsFor(projectId)
    );
    expect(secondRes.status).toBe(409);
    const secondJson = (await secondRes.json()) as {
      error: { code: string };
    };
    expect(secondJson.error.code).toBe("RUN_IN_PROGRESS");

    await cancelRunPost(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${projectId}/runs/cancel`,
        { cookie: sessionCookie }
      ),
      paramsFor(projectId)
    );
    await readAllSseEvents(firstRes);
  });

  it("memperbarui judul proyek otomatis maks 6 kata, mempertahankan cadangan saat gagal, dan tidak menimpa rename manual", async () => {
    const db = getDb();
    const fallbackTitle = "Aplikasi pencatat keuangan keluarga har";
    const projectId = await createEmptyProject(fallbackTitle);

    // Sukses -> <= 6 kata
    const updated = await generateAndSaveProjectTitle({
      db,
      projectId,
      modelId: "mock-gpt-4.1",
      promptText: "Aplikasi pencatat keuangan keluarga harian dengan anggaran bulanan",
      expectedInitialTitle: fallbackTitle,
    });
    expect(updated).not.toBeNull();
    expect(updated!.split(" ").length).toBeLessThanOrEqual(AUTO_TITLE_MAX_WORDS);
    expect(getProjectById(db, projectId)?.title).toBe(updated);

    // Rename manual tidak boleh ditimpa
    const proj2 = await createEmptyProject(fallbackTitle);
    updateProject(db, proj2, { title: "Judul Manual Pengguna" });
    const skipped = await generateAndSaveProjectTitle({
      db,
      projectId: proj2,
      modelId: "mock-gpt-4.1",
      promptText: "Aplikasi pencatat keuangan keluarga harian",
      expectedInitialTitle: fallbackTitle,
    });
    expect(skipped).toBeNull();
    expect(getProjectById(db, proj2)?.title).toBe("Judul Manual Pengguna");

    // Gagal -> tetap judul cadangan 40 karakter
    const proj3 = await createEmptyProject(fallbackTitle);
    await mock!.reset("error-401");
    const failed = await generateAndSaveProjectTitle({
      db,
      projectId: proj3,
      modelId: "mock-gpt-4.1",
      promptText: "Aplikasi pencatat keuangan keluarga harian",
      expectedInitialTitle: fallbackTitle,
    });
    expect(failed).toBeNull();
    expect(getProjectById(db, proj3)?.title).toBe(fallbackTitle);
    expect(
      db.select().from(projects).where(eq(projects.id, proj3)).get()?.title
    ).toBe(fallbackTitle);
  });
});
