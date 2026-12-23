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
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { getProjectDecision } from "@/server/db/decisions";
import { getProjectById } from "@/server/db/projects";
import { messages } from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";
import { listProjectStackItems } from "@/server/db/stack";
import {
  parseNodeLtsReleases,
  parseNpmRegistryDocument,
  parsePypiRegistryDocument,
  setRegistryClientOverride,
  type RegistryClient,
} from "@/server/registry";
import { parseFeatureCardPayload } from "@/types/features";
import {
  parseStackConfirmPayload,
  parseStackConfirmState,
  parseStackWizardPayload,
  STACK_FINAL_DECISION_KEY,
  type StackConfirmPayload,
  type StackFinalDecision,
} from "@/types/stack";
import registryFixtures from "../fixtures/registry-fixtures.json";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const MOCK_GATEWAY_SCRIPT = path.join(PROJECT_ROOT, "scripts", "mock-gateway.mjs");
const SECRET_API_KEY = "sk-stack-verify-mock-secret-9900";

interface StartedMockGateway {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startMockGateway(
  scenario = "normal"
): Promise<StartedMockGateway> {
  const child: ChildProcessByStdio<null, Readable, Readable> = spawn(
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

  return {
    baseUrl,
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

function createFixtureRegistryClient(
  calls: { npm: string[]; pypi: string[]; node: number },
  options: { unreachable?: boolean } = {}
): RegistryClient {
  return {
    fetchNodeLtsReleases: async () => {
      calls.node += 1;
      if (options.unreachable) {
        return {
          status: "unreachable",
          registry: "nodejs",
          error: "Jaringan fixture dimatikan.",
        };
      }
      return {
        status: "ok",
        data: parseNodeLtsReleases(registryFixtures.nodeLts),
      };
    },
    fetchNpmPackage: async (name) => {
      calls.npm.push(name);
      if (options.unreachable) {
        return {
          status: "unreachable",
          registry: "npm",
          error: "Registry npm fixture tidak terjangkau.",
        };
      }
      const doc = (registryFixtures.npm as Record<string, unknown>)[name];
      const parsed = doc ? parseNpmRegistryDocument(name, doc) : null;
      return parsed ? { status: "ok", data: parsed } : { status: "not_found", name };
    },
    fetchPypiPackage: async (name) => {
      calls.pypi.push(name);
      if (options.unreachable) {
        return {
          status: "unreachable",
          registry: "pypi",
          error: "Registry PyPI fixture tidak terjangkau.",
        };
      }
      const doc = (registryFixtures.pypi as Record<string, unknown>)[name];
      const parsed = doc ? parsePypiRegistryDocument(name, doc) : null;
      return parsed ? { status: "ok", data: parsed } : { status: "not_found", name };
    },
  };
}

describe("integrasi Step S-19: verifikasi stack dan versi", () => {
  let dataDir = "";
  let sessionCookie = "";
  let mock: StartedMockGateway | null = null;
  let registryCalls = { npm: [] as string[], pypi: [] as string[], node: 0 };
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    registryCalls = { npm: [], pypi: [], node: 0 };
    setRegistryClientOverride(createFixtureRegistryClient(registryCalls));

    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-stack-verify-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "stack-verify-secret-32-characters-ok";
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
        body: { password: "password-stack-verify-1", confirm: "password-stack-verify-1" },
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

  async function setupProjectInVerifikasiStage(
    ideaText = "Aplikasi manajemen stok harian toko kelontong dengan laporan transaksi."
  ): Promise<{
    projectId: string;
    confirmCardId: string;
    payload: StackConfirmPayload;
  }> {
    const createRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
        body: { title: "Proyek Verifikasi Stack" },
      })
    );
    const { projectId } = (await createRes.json()) as { projectId: string };

    // 1. Analisis
    await readAllSseEvents(
      await chatPost(
        makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
          cookie: sessionCookie,
          body: { text: ideaText, modelId: "mock-gpt-4.1" },
        }),
        { params: Promise.resolve({ id: projectId }) }
      )
    );

    // 2. Fitur
    await readAllSseEvents(
      await actionsPost(
        makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
          cookie: sessionCookie,
          body: { action: "proceed" },
        }),
        { params: Promise.resolve({ id: projectId }) }
      )
    );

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

    await readAllSseEvents(
      await actionsPost(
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
      )
    );

    // 3. Stack wizard
    await readAllSseEvents(
      await actionsPost(
        makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
          cookie: sessionCookie,
          body: { action: "confirm_features" },
        }),
        { params: Promise.resolve({ id: projectId }) }
      )
    );

    const stackCard = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .find((m) => m.kind === "card" && m.card_type === "stack_wizard")!;
    const wizardPayload = parseStackWizardPayload(stackCard.payload_json)!;
    const answers: Record<string, { value: string }> = {};
    for (const q of wizardPayload.questions) {
      answers[q.id] = { value: q.options[0]!.value };
    }

    // 4. Submit stack answers -> verifikasi + stack_confirm card
    const submitRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: {
          action: "submit_stack_answers",
          messageId: stackCard.id,
          answers,
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(submitRes.status).toBe(200);
    await readAllSseEvents(submitRes);

    const confirmCard = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .find((m) => m.kind === "card" && m.card_type === "stack_confirm");
    expect(confirmCard).toBeDefined();

    return {
      projectId,
      confirmCardId: confirmCard!.id,
      payload: parseStackConfirmPayload(confirmCard!.payload_json)!,
    };
  }

  it("menyelesaikan konflik peer react ^19 vs React 18, menandai non-registry tidak terverifikasi, dan approve_stack menyimpan stack_items lalu pindah ke style", async () => {
    const { projectId, confirmCardId, payload } =
      await setupProjectInVerifikasiStage();
    const db = getDb();

    expect(getProjectById(db, projectId)?.stage).toBe("verifikasi");
    expect(payload.registryStatus).toBe("ok");
    expect(payload.runtime).toBe("Node.js 22.14.0 LTS");
    expect(payload.installCommand).toBe(
      "npm install -E next@15.2.0 react@18.3.1 lucide-react@0.450.0"
    );

    const iconRow = payload.rows.find((r) => r.name === "lucide-react");
    expect(iconRow?.version).toBe("0.450.0");
    expect(iconRow?.resolvedFrom).toBe("0.475.0");
    expect(payload.resolvedConflicts?.length).toBeGreaterThanOrEqual(1);

    const sqliteRow = payload.rows.find((r) => r.name === "SQLite");
    expect(sqliteRow?.verified).toBe(false);
    expect(sqliteRow?.version).toBe("tidak terverifikasi");

    // 401 tanpa sesi & 403 origin asing
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            body: { action: "approve_stack" },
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
            body: { action: "approve_stack" },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(403);

    // Persetujuan valid
    const approveRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: { action: "approve_stack" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(approveRes.status).toBe(200);
    await readAllSseEvents(approveRes);

    expect(getProjectById(db, projectId)?.stage).toBe("style");

    const savedItems = listProjectStackItems(db, projectId);
    expect(savedItems.length).toBe(payload.rows.length);
    const savedNext = savedItems.find((item) => item.name === "next");
    expect(savedNext?.verified).toBe(1);
    expect(savedNext?.verified_at).toBeTruthy();
    const savedSqlite = savedItems.find((item) => item.name === "SQLite");
    expect(savedSqlite?.verified).toBe(0);
    expect(savedSqlite?.verified_at).toBeNull();

    const finalDecision = getProjectDecision<StackFinalDecision>(
      db,
      projectId,
      STACK_FINAL_DECISION_KEY
    );
    expect(finalDecision?.sourceMessageId).toBe(confirmCardId);
    expect(finalDecision?.installCommand).toBe(payload.installCommand);

    const updatedCard = db
      .select()
      .from(messages)
      .where(eq(messages.id, confirmCardId))
      .get();
    expect(parseStackConfirmState(updatedCard?.state_json).approved).toBe(true);

    // Approve ulang harus 409 CONFLICT
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            body: { action: "approve_stack" },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(409);
  });

  it("menolak paket tidak ada di registry dan mengembalikannya ke AI untuk pengganti", async () => {
    const { payload } = await setupProjectInVerifikasiStage(
      "Aplikasi catatan proyek uji-paket-hilang untuk memeriksa penolakan registry."
    );

    expect(payload.rows.some((r) => r.name === "paket-hantu-xyz")).toBe(false);
    expect(payload.rows.some((r) => r.name === "zod")).toBe(true);
    expect(
      payload.replacedPackages?.some(
        (rep) =>
          rep.originalName === "paket-hantu-xyz" && rep.replacementName === "zod"
      )
    ).toBe(true);
  });

  it("perubahan lewat prompt box hanya memverifikasi ulang paket yang berubah", async () => {
    const { projectId, confirmCardId } = await setupProjectInVerifikasiStage();
    registryCalls.npm.length = 0;

    const revRes = await chatPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/chat`, {
        cookie: sessionCookie,
        body: {
          text: "Tambahkan paket zod untuk validasi skema.",
          modelId: "mock-gpt-4.1",
        },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(revRes.status).toBe(200);
    await readAllSseEvents(revRes);

    // Hanya zod yang baru dicari di registry npm; next/react/lucide-react dipakai ulang dari cache.
    expect(registryCalls.npm).toEqual(["zod"]);

    const db = getDb();
    const cards = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "stack_confirm");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.id).toBe(confirmCardId);
    expect(cards[0]!.superseded).toBe(1);
    expect(cards[1]!.superseded).toBe(0);

    const nextPayload = parseStackConfirmPayload(cards[1]!.payload_json)!;
    expect(nextPayload.rows.some((r) => r.name === "zod" && r.verified)).toBe(true);
  });

  it("menangani registry tidak terjangkau dengan opsi Lanjut tanpa verifikasi dan Coba lagi", async () => {
    setRegistryClientOverride(
      createFixtureRegistryClient(registryCalls, { unreachable: true })
    );

    const { projectId, payload } = await setupProjectInVerifikasiStage();
    expect(payload.registryStatus).toBe("unreachable");
    expect(payload.rows.some((r) => r.status === "unreachable")).toBe(true);

    // Approve langsung sebelum memilih lanjut tanpa verifikasi ditolak 409.
    expect(
      (
        await actionsPost(
          makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
            cookie: sessionCookie,
            body: { action: "approve_stack" },
          }),
          { params: Promise.resolve({ id: projectId }) }
        )
      ).status
    ).toBe(409);

    // Uji coba lagi setelah registry kembali online.
    setRegistryClientOverride(createFixtureRegistryClient(registryCalls));
    const retryRes = await actionsPost(
      makeRequest(`http://127.0.0.1:3000/api/projects/${projectId}/actions`, {
        cookie: sessionCookie,
        body: { action: "retry_stack_verification" },
      }),
      { params: Promise.resolve({ id: projectId }) }
    );
    expect(retryRes.status).toBe(200);
    await readAllSseEvents(retryRes);

    const db = getDb();
    const afterRetryCards = db
      .select()
      .from(messages)
      .where(eq(messages.project_id, projectId))
      .orderBy(asc(messages.seq))
      .all()
      .filter((m) => m.kind === "card" && m.card_type === "stack_confirm");
    const latestPayload = parseStackConfirmPayload(
      afterRetryCards[afterRetryCards.length - 1]!.payload_json
    )!;
    expect(latestPayload.registryStatus).toBe("ok");

    // Uji skenario continue_unverified_stack pada proyek lain saat offline.
    setRegistryClientOverride(
      createFixtureRegistryClient(registryCalls, { unreachable: true })
    );
    const offlineProject = await setupProjectInVerifikasiStage();
    const contRes = await actionsPost(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${offlineProject.projectId}/actions`,
        {
          cookie: sessionCookie,
          body: { action: "continue_unverified_stack" },
        }
      ),
      { params: Promise.resolve({ id: offlineProject.projectId }) }
    );
    expect(contRes.status).toBe(200);
    await readAllSseEvents(contRes);

    const approveOfflineRes = await actionsPost(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${offlineProject.projectId}/actions`,
        {
          cookie: sessionCookie,
          body: { action: "approve_stack" },
        }
      ),
      { params: Promise.resolve({ id: offlineProject.projectId }) }
    );
    expect(approveOfflineRes.status).toBe(200);
    await readAllSseEvents(approveOfflineRes);

    expect(getProjectById(db, offlineProject.projectId)?.stage).toBe("style");
    const offlineItems = listProjectStackItems(db, offlineProject.projectId);
    expect(offlineItems.every((i) => i.verified === 0 && i.verified_at === null)).toBe(
      true
    );
  });
});
