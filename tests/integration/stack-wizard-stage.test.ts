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
import { PATCH as cardStatePatch } from "@/app/api/projects/[id]/cards/[messageId]/state/route";
import { POST as chatPost } from "@/app/api/projects/[id]/chat/route";
import { parseSseBuffer, type ParsedSseEvent } from "@/lib/chat-transport";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { getProjectDecision } from "@/server/db/decisions";
import { getMessageById } from "@/server/db/messages";
import { getProjectById } from "@/server/db/projects";
import { messages } from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";
import {
  parseNodeLtsReleases,
  parseNpmRegistryDocument,
  parsePypiRegistryDocument,
  setRegistryClientOverride,
} from "@/server/registry";
import { parseFeatureCardPayload } from "@/types/features";
import registryFixtures from "../fixtures/registry-fixtures.json";
import {
  parseStackWizardPayload,
  parseStackWizardState,
  STACK_ANSWERS_DECISION_KEY,
  STACK_CUSTOM_OPTION_VALUE,
  type StackAnswersDecision,
  type StackWizardPayload,
} from "@/types/stack";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");
const SECRET_API_KEY = "sk-stack-wizard-mock-secret-7788";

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

describe("integrasi Step S-18: wizard pertanyaan stack", () => {
  let dataDir = "";
  let sessionCookie = "";
  let mock: StartedMockGateway | null = null;
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-stack-wizard-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "stack-wizard-secret-32-characters-ok";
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

    setRegistryClientOverride({
      fetchNodeLtsReleases: async () => ({
        status: "ok",
        data: parseNodeLtsReleases(registryFixtures.nodeLts),
      }),
      fetchNpmPackage: async (name) => {
        const doc = (registryFixtures.npm as Record<string, unknown>)[name];
        const parsed = doc ? parseNpmRegistryDocument(name, doc) : null;
        return parsed ? { status: "ok", data: parsed } : { status: "not_found", name };
      },
      fetchPypiPackage: async (name) => {
        const doc = (registryFixtures.pypi as Record<string, unknown>)[name];
        const parsed = doc ? parsePypiRegistryDocument(name, doc) : null;
        return parsed ? { status: "ok", data: parsed } : { status: "not_found", name };
      },
    });

    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        body: { password: "password-stack-wizard-1", confirm: "password-stack-wizard-1" },
      })
    );
    expect(setupRes.status).toBe(201);
    sessionCookie = extractSessionCookie(setupRes);
  });

  afterEach(async () => {
    setRegistryClientOverride(null);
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

  async function setupProjectInStackStage(): Promise<{
    projectId: string;
    cardId: string;
    payload: StackWizardPayload;
    confirmEvents: ParsedSseEvent[];
  }> {
    const createRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
        body: { title: "Proyek Wizard Stack" },
      })
    );
    expect(createRes.status).toBe(201);
    const { projectId } = (await createRes.json()) as { projectId: string };

    // 1. Tahap analisis -> pesan ide awal
    const chatRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: "Aplikasi pencatat inventaris toko kelontong dengan laporan stok harian.",
          modelId: "mock-gpt-4.1",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(chatRes.status).toBe(200);
    await readAllSseEvents(chatRes);

    // 2. proceed -> tahap fitur dan kartu checklist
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
    const featureCard = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .find((m) => m.kind === "card" && m.card_type === "fitur")!;
    const featurePayload = parseFeatureCardPayload(featureCard.payload_json)!;
    const selections: Record<string, boolean> = {};
    for (const f of featurePayload.features) {
      selections[f.code] = true;
    }

    // 3. submit_features -> kartu fitur_final
    const submitFeaturesRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_features",
          messageId: featureCard.id,
          selections,
          extras: [],
          note: "",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(submitFeaturesRes.status).toBe(200);
    await readAllSseEvents(submitFeaturesRes);

    // 4. confirm_features -> pindah ke stack dan buat kartu stack_wizard
    const confirmRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: { action: "confirm_features" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(confirmRes.status).toBe(200);
    const confirmEvents = await readAllSseEvents(confirmRes);

    const stackCard = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .find((m) => m.kind === "card" && m.card_type === "stack_wizard");
    expect(stackCard).toBeDefined();

    const payload = parseStackWizardPayload(stackCard!.payload_json)!;
    return {
      projectId,
      cardId: stackCard!.id,
      payload,
      confirmEvents,
    };
  }

  it("membuat kartu stack_wizard saat confirm_features, menyimpan progres sementara, dan mendukung regenerasi melewati topik yang sudah diputuskan", async () => {
    const { projectId, cardId, payload, confirmEvents } =
      await setupProjectInStackStage();
    const db = getDb();

    expect(getProjectById(db, projectId)?.stage).toBe("stack");
    expect(payload.questions.length).toBeGreaterThanOrEqual(4);
    expect(payload.questions.length).toBeLessThanOrEqual(8);
    for (const q of payload.questions) {
      expect(q.options.length).toBeGreaterThanOrEqual(2);
      expect(q.options.length).toBeLessThanOrEqual(5);
      expect(q.allowCustom).toBe(true);
    }

    const cardEvent = confirmEvents.find((e) => e.event === "card");
    expect(cardEvent).toBeDefined();
    expect(JSON.parse(cardEvent!.data)).toMatchObject({
      cardType: "stack_wizard",
    });

    // Simpan otomatis sebagian jawaban (termasuk Lainnya) dan indeks aktif -> tahan refresh
    const firstQ = payload.questions[0]!;
    const secondQ = payload.questions[1]!;
    const partialPatchRes = await cardStatePatch(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
        {
          method: "PATCH",
          cookie: sessionCookie,
          body: {
            state: {
              currentIndex: 1,
              answers: {
                [firstQ.id]: { value: firstQ.options[0]!.value },
                [secondQ.id]: {
                  value: STACK_CUSTOM_OPTION_VALUE,
                  custom: "Panda CSS + Radix",
                },
              },
              submitted: true, // Harus dipaksa menjadi false di route PATCH state
            },
          },
        }
      ),
      { params: Promise.resolve({ id: projectId, messageId: cardId }) }
    );
    expect(partialPatchRes.status).toBe(204);

    const refreshedCard = getMessageById(db, projectId, cardId);
    const refreshedState = parseStackWizardState(
      refreshedCard?.state_json,
      payload
    );
    expect(refreshedState.currentIndex).toBe(1);
    expect(refreshedState.answers[firstQ.id]).toEqual({
      value: firstQ.options[0]!.value,
    });
    expect(refreshedState.answers[secondQ.id]).toEqual({
      value: STACK_CUSTOM_OPTION_VALUE,
      custom: "Panda CSS + Radix",
    });
    expect(refreshedState.submitted).toBe(false);

    // Chat di tahap stack membuat ulang kartu wizard & menggantikan kartu lama, melewati database (sqlite)
    const regenRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: "Kami sudah pasti pakai database SQLite dan hosting VPS lokal.",
          modelId: "mock-gpt-4.1",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(regenRes.status).toBe(200);
    const regenEvents = await readAllSseEvents(regenRes);
    expect(regenEvents.some((e) => e.event === "card")).toBe(true);

    const stackCards = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "stack_wizard");
    expect(stackCards).toHaveLength(2);
    expect(stackCards[0]!.superseded).toBe(1);
    expect(stackCards[1]!.superseded).toBe(0);

    const newPayload = parseStackWizardPayload(stackCards[1]!.payload_json)!;
    expect(newPayload.questions.length).toBeGreaterThanOrEqual(4);
    expect(newPayload.questions.some((q) => q.id === "database")).toBe(false);
    expect(newPayload.questions.some((q) => q.id === "hosting")).toBe(false);

    // Submit pada kartu lama yang superseded wajib ditolak 409
    const oldSubmitAnswers: Record<string, { value: string }> = {};
    for (const q of payload.questions) {
      oldSubmitAnswers[q.id] = { value: q.options[0]!.value };
    }
    const supersededRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_stack_answers",
          messageId: stackCards[0]!.id,
          answers: oldSubmitAnswers,
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(supersededRes.status).toBe(409);
  });

  it("memvalidasi submit_stack_answers (401/403/422), menyimpan decisions.stack_answers, mengunci kartu, dan pindah ke verifikasi", async () => {
    const { projectId, cardId, payload } = await setupProjectInStackStage();
    const db = getDb();

    const completeAnswers: Record<string, { value: string; custom?: string }> = {};
    payload.questions.forEach((q, idx) => {
      if (idx === payload.questions.length - 1) {
        completeAnswers[q.id] = {
          value: STACK_CUSTOM_OPTION_VALUE,
          custom: "Agen internal berbasis terminal",
        };
      } else {
        completeAnswers[q.id] = { value: q.options[0]!.value };
      }
    });

    // 401 tanpa sesi
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            body: {
              action: "submit_stack_answers",
              messageId: cardId,
              answers: completeAnswers,
            },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(401);

    // 403 origin asing
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: {
              action: "submit_stack_answers",
              messageId: cardId,
              answers: completeAnswers,
            },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(403);

    // 422 bila ada pertanyaan belum dijawab
    const missingAnswers = { ...completeAnswers };
    delete missingAnswers[payload.questions[1]!.id];
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            body: {
              action: "submit_stack_answers",
              messageId: cardId,
              answers: missingAnswers,
            },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(422);

    // 422 bila memilih "Lainnya" tetapi teks kosong / hanya spasi
    const blankCustomAnswers = {
      ...completeAnswers,
      [payload.questions[0]!.id]: {
        value: STACK_CUSTOM_OPTION_VALUE,
        custom: "   ",
      },
    };
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            body: {
              action: "submit_stack_answers",
              messageId: cardId,
              answers: blankCustomAnswers,
            },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(422);

    // Submit valid
    const submitRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_stack_answers",
          messageId: cardId,
          answers: completeAnswers,
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(submitRes.status).toBe(200);
    const events = await readAllSseEvents(submitRes);
    expect(events[events.length - 1]?.event).toBe("done");
    const donePayload = JSON.parse(events[events.length - 1]!.data) as {
      messageId?: string;
    };
    expect(typeof donePayload.messageId).toBe("string");

    expect(getProjectById(db, projectId)?.stage).toBe("verifikasi");

    const decision = getProjectDecision<StackAnswersDecision>(
      db,
      projectId,
      STACK_ANSWERS_DECISION_KEY
    );
    expect(decision).not.toBeNull();
    expect(decision!.sourceMessageId).toBe(cardId);
    expect(decision!.items).toHaveLength(payload.questions.length);
    expect(decision!.items[decision!.items.length - 1]?.answerLabel).toBe(
      "Agen internal berbasis terminal"
    );

    const submittedCard = getMessageById(db, projectId, cardId);
    expect(parseStackWizardState(submittedCard?.state_json, payload).submitted).toBe(
      true
    );

    // Autosave dan submit ulang setelah dikirim wajib 409
    expect(
      (
        await cardStatePatch(
          makeRequest(
            `http://127.0.0.1:3000/api/projects/${projectId}/cards/${cardId}/state`,
            {
              method: "PATCH",
              cookie: sessionCookie,
              body: {
                state: { currentIndex: 0, answers: completeAnswers },
              },
            }
          ),
          { params: Promise.resolve({ id: projectId, messageId: cardId }) }
        )
      ).status
    ).toBe(409);

    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            body: {
              action: "submit_stack_answers",
              messageId: cardId,
              answers: completeAnswers,
            },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(409);
  });

  it("tetap berhasil membuat stack_wizard pada skenario reject-structured-output", async () => {
    await mock!.reset("reject-structured-output");
    const { projectId, payload } = await setupProjectInStackStage();
    expect(getProjectById(getDb(), projectId)?.stage).toBe("stack");
    expect(payload.questions.length).toBeGreaterThanOrEqual(4);
  });
});
