import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { POST as projectCreatePost } from "@/app/api/projects/route";
import { POST as actionsPost } from "@/app/api/projects/[id]/actions/route";
import { PATCH as cardStatePatch } from "@/app/api/projects/[id]/cards/[messageId]/state/route";
import { POST as chatPost } from "@/app/api/projects/[id]/chat/route";
import { parseSseBuffer, type ParsedSseEvent } from "@/lib/chat-transport";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import {
  getDeletedFeatureCodes,
  listProjectFeatures,
  parseFeatureCodeNumber,
} from "@/server/db/features";
import { getMessageById } from "@/server/db/messages";
import { getProjectById } from "@/server/db/projects";
import { messages } from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";
import {
  parseFeatureCardPayload,
  parseFeatureCardState,
  type FeatureCardPayload,
  type FeatureCardState,
} from "@/types/features";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");
const SECRET_API_KEY = "sk-fitur-mock-secret-3344";

interface StartedMockGateway {
  baseUrl: string;
  controlUrl: string;
  process: ChildProcessByStdio<null, Readable, Readable>;
  close: () => Promise<void>;
  reset: (scenario?: string) => Promise<void>;
  getStats: () => Promise<{
    chatRequests: number;
    requestLog: Array<{ role: string }>;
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
      return (await res.json()) as {
        chatRequests: number;
        requestLog: Array<{ role: string }>;
      };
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
  } = {}
): Request {
  const parsed = new URL(url);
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
    method: options.method ?? "POST",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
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
      events.push(...parseSseBuffer(`${buffer}\n\n`).events);
    }
  } finally {
    reader.releaseLock();
  }

  return events;
}

describe("integrasi tahap Fitur dan kartu FeatureChecklistCard", () => {
  let dataDir = "";
  let sessionCookie = "";
  let mock: StartedMockGateway | null = null;
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-fitur-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "fitur-integration-secret-32-chars-ok";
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
        body: { password: "password-fitur-123", confirm: "password-fitur-123" },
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

  async function createAndAdvanceToFitur(
    description = "Aplikasi catatan belanja rumah tangga sederhana skala kecil."
  ): Promise<{ projectId: string; cardId: string; payload: FeatureCardPayload; state: FeatureCardState }> {
    const createRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
        body: { title: "Proyek Fitur" },
      })
    );
    expect(createRes.status).toBe(201);
    const { projectId } = (await createRes.json()) as { projectId: string };

    const chatRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: description, modelId: "mock-gpt-4.1" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(chatRes.status).toBe(200);
    await readAllSseEvents(chatRes);

    const proceedRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: { action: "proceed" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(proceedRes.status).toBe(200);
    const events = await readAllSseEvents(proceedRes);
    const cardEvent = events.find((e) => e.event === "card");
    expect(cardEvent).toBeDefined();
    expect(events[events.length - 1]?.event).toBe("done");

    const db = getDb();
    expect(getProjectById(db, projectId)?.stage).toBe("fitur");
    const rows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();
    const cardMsg = rows.find((m) => m.kind === "card" && m.card_type === "fitur");
    expect(cardMsg).toBeDefined();

    const payload = parseFeatureCardPayload(cardMsg!.payload_json);
    expect(payload).not.toBeNull();
    const state = parseFeatureCardState(cardMsg!.state_json, payload!);

    return { projectId, cardId: cardMsg!.id, payload: payload!, state };
  }

  it("membuat kartu daftar fitur dengan skala, kode berurutan, dan default centang yang benar", async () => {
    const { projectId, payload, state } = await createAndAdvanceToFitur();
    const db = getDb();

    expect(payload.totalCount).toBeGreaterThanOrEqual(20);
    expect(payload.totalCount).toBeLessThanOrEqual(150);
    expect(payload.features[0]?.code).toBe("F-001");

    // Pastikan default centang: MVP & source user = true, Lanjutan + ai = false
    for (const feat of payload.features) {
      const expected = feat.tier === "MVP" || feat.source === "user";
      expect(feat.defaultSelected).toBe(expected);
      expect(state.selections[feat.code]).toBe(expected);
    }

    const dbFeatures = listProjectFeatures(db, projectId);
    expect(dbFeatures).toHaveLength(payload.totalCount);
    expect(dbFeatures[0]?.code).toBe("F-001");
  });

  it("mendukung PATCH autosave state kartu dengan validasi keamanan dan mempertahankan data", async () => {
    const { projectId, cardId, payload, state } = await createAndAdvanceToFitur();

    // 401 tanpa sesi
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
            { method: "PATCH", body: { state } }
          ),
          { params: Promise.resolve({ id: projectId, messageId: cardId }) }
        )
      ).status
    ).toBe(401);

    // 403 origin asing
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
            {
              method: "PATCH",
              cookie: sessionCookie,
              origin: "https://evil.example",
              body: { state },
            }
          ),
          { params: Promise.resolve({ id: projectId, messageId: cardId }) }
        )
      ).status
    ).toBe(403);

    // 422 ekstra lebih dari 200 karakter
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
            {
              method: "PATCH",
              cookie: sessionCookie,
              body: {
                state: {
                  selections: state.selections,
                  extras: [{ text: "x".repeat(201), checked: true }],
                  note: "",
                },
              },
            }
          ),
          { params: Promise.resolve({ id: projectId, messageId: cardId }) }
        )
      ).status
    ).toBe(422);

    // 404 pesan tidak ada
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/tidak-ada/state`,
            { method: "PATCH", cookie: sessionCookie, body: { state } }
          ),
          { params: Promise.resolve({ id: projectId, messageId: "tidak-ada" }) }
        )
      ).status
    ).toBe(404);

    // 204 simpan valid & paksa submitted tetap false
    const firstCode = payload.features[0]!.code;
    const updatedSelections = { ...state.selections, [firstCode]: false };
    const patchRes = await cardStatePatch(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
        {
          method: "PATCH",
          cookie: sessionCookie,
          body: {
            state: {
              selections: updatedSelections,
              extras: [{ id: "ex-1", text: "Sinkronisasi kalender", checked: true }],
              note: "Fokus pada kecepatan input",
              submitted: true,
            },
          },
        }
      ),
      { params: Promise.resolve({ id: projectId, messageId: cardId }) }
    );
    expect(patchRes.status).toBe(204);

    const savedMsg = getMessageById(getDb(), projectId, cardId);
    const savedState = parseFeatureCardState(savedMsg?.state_json, payload);
    expect(savedState.selections[firstCode]).toBe(false);
    expect(savedState.extras).toEqual([
      { id: "ex-1", text: "Sinkronisasi kalender", checked: true },
    ]);
    expect(savedState.note).toBe("Fokus pada kecepatan input");
    expect(savedState.submitted).toBe(false);
  });

  it("memproses submit_features: menolak 0 pilihan, mengabaikan ekstra kosong, dan mengunci kartu setelah dikirim", async () => {
    const { projectId, cardId, payload } = await createAndAdvanceToFitur();
    const emptySelections: Record<string, boolean> = {};
    for (const feat of payload.features) {
      emptySelections[feat.code] = false;
    }

    // 422 bila tidak ada fitur dipilih (baris ekstra kosong diabaikan)
    const emptyRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_features",
          messageId: cardId,
          selections: emptySelections,
          extras: [{ text: "   ", checked: true }],
          note: "",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(emptyRes.status).toBe(422);

    // Pilih 2 fitur katalog + 1 ekstra valid + 1 ekstra kosong
    const pickedA = payload.features[0]!.code;
    const pickedB = payload.features[1]!.code;
    const submitSelections = { ...emptySelections, [pickedA]: true, [pickedB]: true };

    const submitRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_features",
          messageId: cardId,
          selections: submitSelections,
          extras: [
            { text: "   ", checked: true },
            { text: "Integrasi WhatsApp", checked: true },
          ],
          note: `${pickedA} buat lebih ringkas`,
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(submitRes.status).toBe(200);
    const events = await readAllSseEvents(submitRes);
    expect(events[events.length - 1]?.event).toBe("done");

    const db = getDb();
    const dbFeatures = listProjectFeatures(db, projectId);
    const selectedFeatures = dbFeatures.filter((f) => f.selected === 1);
    expect(selectedFeatures.map((f) => f.code)).toContain(pickedA);
    expect(selectedFeatures.map((f) => f.code)).toContain(pickedB);
    expect(
      selectedFeatures.some(
        (f) => f.name === "Integrasi WhatsApp" && f.source === "user"
      )
    ).toBe(true);
    expect(selectedFeatures).toHaveLength(3);

    const cardMsg = getMessageById(db, projectId, cardId);
    const finalState = parseFeatureCardState(cardMsg?.state_json, payload);
    expect(finalState.submitted).toBe(true);
    expect(finalState.extras).toEqual([
      { text: "Integrasi WhatsApp", checked: true },
    ]);
    expect(finalState.note).toBe(`${pickedA} buat lebih ringkas`);

    // 409 bila PATCH autosave atau submit ulang dilakukan setelah terkirim
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
            {
              method: "PATCH",
              cookie: sessionCookie,
              body: {
                state: { selections: submitSelections, extras: [], note: "" },
              },
            }
          ),
          { params: Promise.resolve({ id: projectId, messageId: cardId }) }
        )
      ).status
    ).toBe(409);
  });

  it("instruksi saat kartu fitur belum disubmit membuat kartu baru, menandai kartu lama Digantikan, dan tidak memakai ulang kode", async () => {
    const { projectId, cardId: firstCardId, payload: firstPayload } =
      await createAndAdvanceToFitur();
    const firstCodes = firstPayload.features.map((f) => f.code);
    const maxFirstNumber = Math.max(
      ...firstCodes.map((c) => parseFeatureCodeNumber(c) ?? 0)
    );

    await mock!.reset("normal");
    const instructRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: "Tambahkan lebih banyak fitur pengingat dan laporan bulanan.",
          modelId: "mock-gpt-4.1",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(instructRes.status).toBe(200);
    const instructEvents = await readAllSseEvents(instructRes);
    expect(instructEvents.some((e) => e.event === "card")).toBe(true);
    expect(instructEvents[instructEvents.length - 1]?.event).toBe("done");

    const db = getDb();
    const oldCard = getMessageById(db, projectId, firstCardId);
    expect(oldCard?.superseded).toBe(1);

    const cardRows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "fitur");
    expect(cardRows).toHaveLength(2);
    expect(cardRows[0]?.superseded).toBe(1);
    expect(cardRows[1]?.superseded).toBe(0);

    const secondPayload = parseFeatureCardPayload(cardRows[1]?.payload_json);
    expect(secondPayload).not.toBeNull();
    const secondCodes = secondPayload!.features.map((f) => f.code);
    const minSecondNumber = Math.min(
      ...secondCodes.map((c) => parseFeatureCodeNumber(c) ?? Number.MAX_SAFE_INTEGER)
    );

    // Pastikan kode lama tidak pernah dipakai ulang dan dicatat di decisions.deleted_feature_codes
    expect(minSecondNumber).toBe(maxFirstNumber + 1);
    const deletedCodes = getDeletedFeatureCodes(db, projectId);
    for (const oldCode of firstCodes) {
      expect(deletedCodes).toContain(oldCode);
      expect(secondCodes).not.toContain(oldCode);
    }

    // Kartu lama yang digantikan menolak PATCH autosave (409)
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/${firstCardId}/state`,
            {
              method: "PATCH",
              cookie: sessionCookie,
              body: {
                state: { selections: {}, extras: [], note: "ubah kartu lama" },
              },
            }
          ),
          { params: Promise.resolve({ id: projectId, messageId: firstCardId }) }
        )
      ).status
    ).toBe(409);
  });
});
