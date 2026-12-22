import {
  execFileSync,
  spawn,
  type ChildProcessByStdio,
} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { POST as projectCreatePost } from "@/app/api/projects/route";
import { POST as actionsPost } from "@/app/api/projects/[id]/actions/route";
import { POST as chatPost } from "@/app/api/projects/[id]/chat/route";
import { parseSseBuffer, type ParsedSseEvent } from "@/lib/chat-transport";
import {
  FEATURES_FINAL_DECISION_KEY,
  FEATURES_PENDING_CLARIFICATION_KEY,
} from "@/server/ai/pipeline";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { getProjectDecision } from "@/server/db/decisions";
import {
  listProjectFeatures,
  parseFeatureCodeNumber,
  recordDeletedFeatureCodes,
} from "@/server/db/features";
import { getMessageById } from "@/server/db/messages";
import { getProjectById } from "@/server/db/projects";
import { messages } from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";
import {
  parseFeatureCardPayload,
  parseFeatureCardState,
  parseFeatureFinalPayload,
  parseFeatureFinalState,
  type FeatureCardPayload,
  type FeatureCardState,
  type FeatureFinalDecision,
} from "@/types/features";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");
const SECRET_API_KEY = "sk-fitur-final-mock-secret-5566";

interface StartedMockGateway {
  baseUrl: string;
  controlUrl: string;
  process: ChildProcessByStdio<null, Readable, Readable>;
  close: () => Promise<void>;
  reset: (scenario?: string) => Promise<void>;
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

describe("integrasi Step S-17: penerapan catatan fitur & konfirmasi fitur final", () => {
  let dataDir = "";
  let sessionCookie = "";
  let mock: StartedMockGateway | null = null;
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-fitur-final-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "fitur-final-secret-32-characters-ok";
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
        body: { password: "password-fitur-final-1", confirm: "password-fitur-final-1" },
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

  async function setupProjectInFiturStage(): Promise<{
    projectId: string;
    cardId: string;
    payload: FeatureCardPayload;
    state: FeatureCardState;
  }> {
    const createRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
        body: { title: "Proyek Fitur Final" },
      })
    );
    expect(createRes.status).toBe(201);
    const { projectId } = (await createRes.json()) as { projectId: string };

    const chatRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: "Aplikasi pencatat keuangan warung sederhana skala kecil.",
          modelId: "mock-gpt-4.1",
        },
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
    await readAllSseEvents(proceedRes);

    const db = getDb();
    const rows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all();
    const cardMsg = rows.find((m) => m.kind === "card" && m.card_type === "fitur");
    expect(cardMsg).toBeDefined();
    const payload = parseFeatureCardPayload(cardMsg!.payload_json)!;
    const state = parseFeatureCardState(cardMsg!.state_json, payload);
    return { projectId, cardId: cardMsg!.id, payload, state };
  }

  it("menerapkan catatan pada kode valid, menambah ekstra dengan kode baru tanpa memakai ulang kode lama, dan menghormati centang", async () => {
    const { projectId, cardId, payload } = await setupProjectInFiturStage();
    const db = getDb();
    const maxInitial = Math.max(
      ...payload.features.map((f) => parseFeatureCodeNumber(f.code) ?? 0)
    );
    // Simulasikan ada kode lama yang pernah dihapus lebih besar dari maksimum saat ini
    const sentinelNum = maxInitial + 5;
    recordDeletedFeatureCodes(db, projectId, [
      `F-${String(sentinelNum).padStart(3, "0")}`,
    ]);

    const selections: Record<string, boolean> = {};
    for (const feat of payload.features) {
      selections[feat.code] = false;
    }
    const pickedA = payload.features[0]!.code;
    const pickedB = payload.features[1]!.code;
    const unchecked = payload.features[2]!.code;
    selections[pickedA] = true;
    selections[pickedB] = true;
    selections[unchecked] = false;

    const submitRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_features",
          messageId: cardId,
          selections,
          extras: [
            { text: "Laporan Ekspor CSV", checked: true },
            { text: "Jangan Ditambahkan", checked: false },
          ],
          note: `${pickedA} ubah nama jadi Login Kasir`,
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(submitRes.status).toBe(200);
    const events = await readAllSseEvents(submitRes);
    const cardEvent = events.find((e) => e.event === "card");
    expect(cardEvent).toBeDefined();
    expect(JSON.parse(cardEvent!.data)).toMatchObject({
      cardType: "fitur_final",
    });
    expect(events[events.length - 1]?.event).toBe("done");

    const finalRows = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "fitur_final");
    expect(finalRows).toHaveLength(1);

    const finalPayload = parseFeatureFinalPayload(finalRows[0]!.payload_json)!;
    expect(finalPayload.features.map((f) => f.code)).toContain(pickedA);
    expect(finalPayload.features.map((f) => f.code)).toContain(pickedB);
    expect(finalPayload.features.map((f) => f.code)).not.toContain(unchecked);
    expect(finalPayload.features).toHaveLength(3);

    const updatedItem = finalPayload.features.find((f) => f.code === pickedA);
    expect(updatedItem?.name).toBe("Login Kasir");

    const addedItem = finalPayload.features.find(
      (f) => f.name === "Laporan Ekspor CSV"
    );
    expect(addedItem).toBeDefined();
    expect(addedItem?.code).toBe(`F-${String(sentinelNum + 1).padStart(3, "0")}`);
    expect(addedItem?.source).toBe("user");

    expect(
      finalPayload.features.some((f) => f.name === "Jangan Ditambahkan")
    ).toBe(false);

    expect(
      finalPayload.changes.some((c) => c.kind === "updated" && c.code === pickedA)
    ).toBe(true);
    expect(
      finalPayload.changes.some(
        (c) => c.kind === "added" && c.code === addedItem!.code
      )
    ).toBe(true);
  });

  it("menanyakan klarifikasi bila catatan merujuk kode yang tidak ada (mis. F-999) dan melanjutkan setelah diklarifikasi", async () => {
    const { projectId, cardId, payload } = await setupProjectInFiturStage();
    const selections: Record<string, boolean> = {};
    for (const feat of payload.features) {
      selections[feat.code] = feat.code === payload.features[0]!.code;
    }

    const submitRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_features",
          messageId: cardId,
          selections,
          extras: [{ text: "Sinkronisasi Cloud", checked: true }],
          note: "Ubah F-999 agar mendukung mode offline",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(submitRes.status).toBe(200);
    const events = await readAllSseEvents(submitRes);
    expect(events.some((e) => e.event === "card")).toBe(false);
    const deltaText = events
      .filter((e) => e.event === "delta")
      .map((e) => String((JSON.parse(e.data) as { text?: string }).text ?? ""))
      .join("");
    expect(deltaText).toContain("F-999");

    const db = getDb();
    expect(
      getProjectDecision(db, projectId, FEATURES_PENDING_CLARIFICATION_KEY)
    ).not.toBeNull();
    const cardsBeforeClarify = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "fitur_final");
    expect(cardsBeforeClarify).toHaveLength(0);

    // Balas klarifikasi dengan kode yang benar -> menghasilkan kartu fitur_final & membawa extras tertunda
    const clarifyRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: `Maksud saya ${payload.features[0]!.code} buat lebih ringkas`,
          modelId: "mock-gpt-4.1",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(clarifyRes.status).toBe(200);
    const clarifyEvents = await readAllSseEvents(clarifyRes);
    expect(clarifyEvents.some((e) => e.event === "card")).toBe(true);

    expect(
      getProjectDecision(db, projectId, FEATURES_PENDING_CLARIFICATION_KEY)
    ).toBeNull();

    const cardsAfterClarify = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "fitur_final");
    expect(cardsAfterClarify).toHaveLength(1);
    const finalPayload = parseFeatureFinalPayload(
      cardsAfterClarify[0]!.payload_json
    )!;
    expect(
      finalPayload.features.some((f) => f.name === "Sinkronisasi Cloud")
    ).toBe(true);
  });

  it("mendukung 'Ubah lagi' menggantikan kartu lama, menolak F-999 tanpa menggantikan kartu aktif, lalu confirm_features mengunci dan pindah ke stack", async () => {
    const { projectId, cardId, payload } = await setupProjectInFiturStage();
    const selections: Record<string, boolean> = {};
    for (const feat of payload.features) {
      selections[feat.code] = feat.code === payload.features[0]!.code;
    }

    // 1. Submit awal -> kartu fitur_final #1
    const submitRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_features",
          messageId: cardId,
          selections,
          extras: [],
          note: `${payload.features[0]!.code} ubah nama jadi Dasbor Utama`,
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    await readAllSseEvents(submitRes);

    const db = getDb();
    const firstCard = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .all()
      .find((m) => m.kind === "card" && m.card_type === "fitur_final")!;
    expect(firstCard.superseded).toBe(0);

    // 2. Catatan dengan kode tak dikenal (F-999) tidak boleh menggantikan kartu aktif
    const unknownRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: { text: "Hapus detail pada F-999", modelId: "mock-gpt-4.1" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    const unknownEvents = await readAllSseEvents(unknownRes);
    const unknownDelta = unknownEvents
      .filter((e) => e.event === "delta")
      .map((e) => String((JSON.parse(e.data) as { text?: string }).text ?? ""))
      .join("");
    expect(unknownDelta).toContain("F-999");
    expect(getMessageById(db, projectId, firstCard.id)?.superseded).toBe(0);

    // 3. Ubah lagi via chat -> kartu fitur_final #2 menggantikan kartu #1
    const editRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: `Tambahkan fitur Backup Otomatis dan ${payload.features[0]!.code} ubah nama jadi Beranda Pintar`,
          modelId: "mock-gpt-4.1",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    const editEvents = await readAllSseEvents(editRes);
    expect(editEvents.some((e) => e.event === "card")).toBe(true);

    const allFinalCards = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "fitur_final");
    expect(allFinalCards).toHaveLength(2);
    expect(allFinalCards[0]!.superseded).toBe(1);
    expect(allFinalCards[1]!.superseded).toBe(0);

    // 4. Keamanan confirm_features: 401 tanpa sesi, 403 origin asing
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            body: { action: "confirm_features" },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(401);
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: { action: "confirm_features" },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(403);

    // 5. Konfirmasi fitur final -> mengunci fitur, menyimpan ringkasan baru ke decisions, pindah ke stack
    const confirmRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: { action: "confirm_features" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(confirmRes.status).toBe(200);
    const confirmEvents = await readAllSseEvents(confirmRes);
    expect(confirmEvents[confirmEvents.length - 1]?.event).toBe("done");

    expect(getProjectById(db, projectId)?.stage).toBe("stack");
    const dbFeatures = listProjectFeatures(db, projectId);
    expect(dbFeatures.every((f) => f.locked === 1)).toBe(true);

    const decision = getProjectDecision<FeatureFinalDecision>(
      db,
      projectId,
      FEATURES_FINAL_DECISION_KEY
    );
    expect(decision).not.toBeNull();
    expect(decision!.sourceMessageId).toBe(allFinalCards[1]!.id);
    expect(
      decision!.features.some((f) => f.name === "Beranda Pintar")
    ).toBe(true);
    expect(
      decision!.features.some((f) => f.name === "Backup Otomatis")
    ).toBe(true);

    const confirmedCard = getMessageById(db, projectId, allFinalCards[1]!.id);
    expect(parseFeatureFinalState(confirmedCard?.state_json).confirmed).toBe(
      true
    );

    // 6. Konfirmasi ulang harus ditolak (409)
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            body: { action: "confirm_features" },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(409);
  });
});
