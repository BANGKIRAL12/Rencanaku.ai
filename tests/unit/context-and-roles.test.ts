import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildRoleContext,
  DEFAULT_RECENT_MESSAGES_LIMIT,
  extractRelevantPrdSections,
  formatLockedDecisions,
  shouldSendRawAttachment,
} from "@/server/ai/context";
import {
  AI_ROLE_IDS,
  AI_ROLES,
  getRoleDefinition,
  ROUTER_MAX_OUTPUT_TOKENS,
} from "@/server/ai/roles";
import { buildHeaderTokenDisplay } from "@/lib/header-token-display";
import { calculateTokenCost, formatCostUsd } from "@/lib/format";
import { closeDb, getDb } from "@/server/db/client";
import { getAttachmentById } from "@/server/db/attachments";
import {
  getStageConversationSummary,
  upsertProjectDecision,
} from "@/server/db/decisions";
import { getProjectTokenStats } from "@/server/db/messages";
import {
  aiRuns,
  attachments,
  documents,
  features,
  messages,
  modelsCache,
  projects,
} from "@/server/db/schema";

const MIGRATE_SCRIPT = path.join(process.cwd(), "scripts", "migrate.mjs");

describe("AI roles uniform registry (FR-35)", () => {
  it("registers all 10 required roles with no tools and uniform contract", () => {
    expect(AI_ROLE_IDS).toEqual([
      "router",
      "analis",
      "fitur",
      "arsitek",
      "desainer",
      "prd",
      "perencana",
      "debugger",
      "peninjau",
      "peringkas",
    ]);

    for (const id of AI_ROLE_IDS) {
      const def = getRoleDefinition(id);
      expect(def).toBe(AI_ROLES[id]);
      expect(def.id).toBe(id);
      expect(def.hasTools).toBe(false);
      expect(["text", "json"]).toContain(def.outputKind);
      expect(def.marker).toBe(`[ROLE:${id}]`);
      expect(def.systemPrompt).toContain(`[ROLE:${id}]`);
      expect(def.buildSystemInstruction("Aturan tambahan.")).toContain(
        "Aturan tambahan."
      );
    }

    expect(ROUTER_MAX_OUTPUT_TOKENS).toBe(100);
    expect(AI_ROLES.router.defaultMaxOutputTokens).toBe(100);
    expect(AI_ROLES.router.outputKind).toBe("json");
  });
});

describe("Context composer & token budget (FR-36)", () => {
  let tempDir: string;
  let originalDataDir: string | undefined;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-context-test-"));
    originalDataDir = process.env.DATA_DIR;
    process.env.DATA_DIR = tempDir;

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: tempDir },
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
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  function seedProject(stage: string = "analisis"): string {
    const db = getDb();
    const projectId = "proj-ctx-001";
    const now = new Date("2026-12-20T00:00:00.000Z").toISOString();
    db.insert(projects)
      .values({
        id: projectId,
        title: "Proyek Konteks Uji",
        stage,
        agent: "opencode",
        model_id: "mock-gpt-4.1",
        created_at: now,
        updated_at: now,
      })
      .run();
    return projectId;
  }

  it("enforces raw attachment rule strictly for origin message in analisis and fitur", () => {
    expect(shouldSendRawAttachment({ stage: "analisis", isOriginMessage: true })).toBe(true);
    expect(shouldSendRawAttachment({ stage: "fitur", isOriginMessage: true })).toBe(true);
    expect(shouldSendRawAttachment({ stage: "analisis", isOriginMessage: false })).toBe(false);
    expect(shouldSendRawAttachment({ stage: "fitur", isOriginMessage: false })).toBe(false);
    expect(shouldSendRawAttachment({ stage: "stack", isOriginMessage: true })).toBe(false);
    expect(shouldSendRawAttachment({ stage: "prd", isOriginMessage: true })).toBe(false);
  });

  it("summarizes a 200-message conversation within budget while keeping locked decisions intact", async () => {
    const db = getDb();
    const projectId = seedProject("stack");
    const now = new Date("2026-12-20T00:00:00.000Z").toISOString();

    upsertProjectDecision(db, projectId, "description", "Aplikasi manajemen tugas tim kecil.");
    upsertProjectDecision(db, projectId, "stack_final", {
      framework: "Next.js 16.5.3",
      database: "SQLite better-sqlite3",
    });

    db.insert(features)
      .values([
        {
          project_id: projectId,
          code: "F-001",
          name: "Autentikasi Sesi Aman",
          description: "Pengguna masuk memakai password bersama terproteksi.",
          category: "Akses",
          tier: "MVP",
          effort: "S",
          source: "user",
          selected: 1,
          locked: 1,
          position: 1,
          created_at: now,
        },
        {
          project_id: projectId,
          code: "F-002",
          name: "Papan Kanban",
          description: "Kelola tugas harian dalam kolom status.",
          category: "Tugas",
          tier: "MVP",
          effort: "S",
          source: "ai",
          selected: 1,
          locked: 1,
          position: 2,
          created_at: now,
        },
      ])
      .run();

    for (let i = 1; i <= 200; i += 1) {
      db.insert(messages)
        .values({
          id: `msg-${i}`,
          project_id: projectId,
          role: i % 2 === 1 ? "user" : "assistant",
          kind: "text",
          content_md: `Pesan ke-${i}: pembahasan detail arsitektur modul ${i} dengan kebutuhan integrasi lokal dan validasi data terstruktur.`,
          superseded: 0,
          interrupted: 0,
          seq: i,
          created_at: now,
        })
        .run();
    }

    let summarizerCalls = 0;
    const result = await buildRoleContext({
      db,
      projectId,
      role: "arsitek",
      modelId: "mock-gpt-4.1",
      stage: "stack",
      budgetOverride: 4000,
      summarizeConversation: async ({ previousSummary }) => {
        summarizerCalls += 1;
        return previousSummary
          ? `${previousSummary}\n- Ringkasan lanjutan batch ${summarizerCalls}.`
          : "- Ringkasan awal: tim merancang aplikasi tugas dengan Next.js dan SQLite.";
      },
    });

    expect(summarizerCalls).toBeGreaterThan(0);
    expect(result.estimatedTokens).toBeLessThanOrEqual(result.budget);
    expect(result.lockedDecisionsIntact).toBe(true);
    expect(result.system).toContain("description: Aplikasi manajemen tugas tim kecil.");
    expect(result.system).toContain("Next.js 16.5.3");
    expect(result.system).toContain("F-001 [MVP/S] Autentikasi Sesi Aman");
    expect(result.system).toContain("F-002 [MVP/S] Papan Kanban");
    expect(result.keptMessageCount).toBeLessThanOrEqual(DEFAULT_RECENT_MESSAGES_LIMIT);
    expect(result.summarizedMessageCount).toBeGreaterThanOrEqual(190);
    expect(result.summary).toBeTruthy();

    // Pastikan ringkasan tersimpan di tabel decisions (`summary_stack`).
    const savedSummary = getStageConversationSummary(db, projectId, "stack");
    expect(savedSummary).toBe(result.summary);
  });

  it("creates attachments.summary once and reuses it outside raw stages", async () => {
    const db = getDb();
    const projectId = seedProject("analisis");
    const now = new Date("2026-12-20T00:00:00.000Z").toISOString();
    const rawText = "ISI_MENTAH_RAHASIA_LAMPIRAN_12345 ".repeat(20);

    db.insert(messages)
      .values({
        id: "msg-att-1",
        project_id: projectId,
        role: "user",
        kind: "text",
        content_md: "Tolong pelajari catatan ini.",
        superseded: 0,
        interrupted: 0,
        seq: 1,
        created_at: now,
      })
      .run();

    db.insert(attachments)
      .values({
        id: "att-doc-1",
        project_id: projectId,
        message_id: "msg-att-1",
        kind: "document",
        filename: "spesifikasi.md",
        mime: "text/markdown",
        size_bytes: rawText.length,
        path: "uploads/proj-ctx-001/spesifikasi.md",
        extracted_text: rawText,
        truncated: 0,
        summary: null,
        token_estimate: 120,
        created_at: now,
      })
      .run();

    // Pada tahap analisis di pesan asal: teks mentah dikirim.
    const rawCtx = await buildRoleContext({
      db,
      projectId,
      role: "analis",
      modelId: "mock-gpt-4.1",
      stage: "analisis",
      originMessageId: "msg-att-1",
      summarizeAttachment: async () => "Ringkasan yang seharusnya belum dipakai.",
    });
    expect(JSON.stringify(rawCtx.messages)).toContain("ISI_MENTAH_RAHASIA_LAMPIRAN_12345");
    expect(rawCtx.attachmentSummariesCreated).toBe(0);

    // Pada tahap stack: teks mentah diganti ringkasan dan disimpan sekali.
    let summarizeCount = 0;
    const stackCtxFirst = await buildRoleContext({
      db,
      projectId,
      role: "arsitek",
      modelId: "mock-gpt-4.1",
      stage: "stack",
      originMessageId: "msg-att-1",
      summarizeAttachment: async () => {
        summarizeCount += 1;
        return "Ringkasan ringkas dokumen spesifikasi.";
      },
    });
    expect(summarizeCount).toBe(1);
    expect(stackCtxFirst.attachmentSummariesCreated).toBe(1);
    expect(JSON.stringify(stackCtxFirst.messages)).not.toContain(
      "ISI_MENTAH_RAHASIA_LAMPIRAN_12345"
    );
    expect(JSON.stringify(stackCtxFirst.messages)).toContain(
      "Ringkasan ringkas dokumen spesifikasi."
    );
    expect(getAttachmentById(db, "att-doc-1")?.summary).toBe(
      "Ringkasan ringkas dokumen spesifikasi."
    );

    // Pemanggilan berikutnya memakai attachments.summary tersimpan tanpa meringkas ulang.
    const stackCtxSecond = await buildRoleContext({
      db,
      projectId,
      role: "arsitek",
      modelId: "mock-gpt-4.1",
      stage: "stack",
      originMessageId: "msg-att-1",
      summarizeAttachment: async () => {
        summarizeCount += 1;
        return "Seharusnya tidak dipanggil lagi.";
      },
    });
    expect(summarizeCount).toBe(1);
    expect(stackCtxSecond.attachmentSummariesCreated).toBe(0);
    expect(JSON.stringify(stackCtxSecond.messages)).toContain(
      "Ringkasan ringkas dokumen spesifikasi."
    );
  });

  it("downgrades oversized parent document to outline and extracts only referenced PRD sections", async () => {
    const db = getDb();
    const projectId = seedProject("plan");
    const now = new Date("2026-12-20T00:00:00.000Z").toISOString();

    upsertProjectDecision(db, projectId, "description", "Aplikasi inventaris gudang.");
    const longBody = "Detail spesifikasi inventaris panjang untuk pengujian batas anggaran konteks. ".repeat(
      250
    );
    const prdMd = [
      "# PRD Inventaris",
      "## 1. Ringkasan",
      "Ringkasan singkat.",
      "## 4. Persyaratan Fungsional",
      `### F-001 Scan Barcode\n${longBody}`,
      "### F-002 Laporan Stok\nLaporan stok bulanan dengan ekspor CSV.",
    ].join("\n\n");

    db.insert(documents)
      .values({
        id: "doc-prd-1",
        project_id: projectId,
        type: "prd",
        content_md: prdMd,
        status: "disetujui",
        stale: 0,
        generated_at: now,
        updated_at: now,
      })
      .run();

    const planCtx = await buildRoleContext({
      db,
      projectId,
      role: "perencana",
      modelId: "mock-gpt-4.1",
      stage: "plan",
      budgetOverride: 4000,
    });
    expect(planCtx.parentDocsMode).toBe("outline");
    expect(planCtx.estimatedTokens).toBeLessThanOrEqual(4000);
    expect(planCtx.lockedDecisionsIntact).toBe(true);
    expect(planCtx.system).toContain("# PRD Inventaris");

    const relevant = extractRelevantPrdSections(prdMd, ["F-002"]);
    expect(relevant).toContain("F-002 Laporan Stok");
    expect(relevant).not.toContain(longBody.slice(0, 60));

    const emptyLocked = formatLockedDecisions({ summary_analisis: "diabaikan" }, []);
    expect(emptyLocked).toBe("");
  });
});

describe("Token & cost header display (FR-38)", () => {
  it("formats cost with 4 significant digits and hides cost when switch off or price missing", () => {
    // 1 USD / 1M in, 3 USD / 1M out
    const cost = calculateTokenCost(1_000_000, 1_000_000, 1, 3);
    expect(cost).toBe(4);
    expect(formatCostUsd(0.00123456)).toBe("$0,001235");
    expect(formatCostUsd(0.12345)).toBe("$0,1235");
    expect(formatCostUsd(1.2346)).toBe("$1,235");

    // Saklar mati -> biaya tidak ditampilkan
    const hiddenByToggle = buildHeaderTokenDisplay({
      totalTokens: 2500,
      tokensIn: 1000,
      tokensOut: 1500,
      estimated: false,
      showCost: false,
      priceIn: 1,
      priceOut: 3,
    });
    expect(hiddenByToggle.showCost).toBe(false);
    expect(hiddenByToggle.costText).toBeNull();
    expect(hiddenByToggle.label).toBe("2.500 token");

    // Harga model kosong -> biaya tidak ditampilkan
    const hiddenByPrice = buildHeaderTokenDisplay({
      totalTokens: 2500,
      tokensIn: 1000,
      tokensOut: 1500,
      estimated: true,
      showCost: true,
      priceIn: null,
      priceOut: null,
    });
    expect(hiddenByPrice.showCost).toBe(false);
    expect(hiddenByPrice.costText).toBeNull();
    expect(hiddenByPrice.label).toBe("2.500 token (perkiraan)");

    // Saklar aktif dan harga tersedia -> token + biaya 4 angka penting
    const shown = buildHeaderTokenDisplay({
      totalTokens: 2_000_000,
      tokensIn: 1_000_000,
      tokensOut: 1_000_000,
      estimated: false,
      showCost: true,
      priceIn: 1,
      priceOut: 3,
    });
    expect(shown.showCost).toBe(true);
    expect(shown.costText).toBe("$4,000");
    expect(shown.label).toBe("2.000.000 token · $4,000");
  });

  it("aggregates total tokens and live cost estimate from ai_runs and models_cache", () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-tokens-"));
    const prev = process.env.DATA_DIR;
    process.env.DATA_DIR = tempDir;

    try {
      execFileSync(process.execPath, [MIGRATE_SCRIPT], {
        env: { ...process.env, DATA_DIR: tempDir },
        stdio: "pipe",
      });
      const db = getDb();
      const now = new Date("2026-12-20T00:00:00.000Z").toISOString();

      db.insert(modelsCache)
        .values({
          id: "model-priced",
          label: "Model Berharga",
          supports_image: 0,
          capability_source: "auto",
          price_in: 1,
          price_out: 3,
          available: 1,
          fetched_at: now,
        })
        .run();

      db.insert(projects)
        .values({
          id: "proj-tok-1",
          title: "Uji Token",
          stage: "analisis",
          agent: "opencode",
          model_id: "model-priced",
          created_at: now,
          updated_at: now,
        })
        .run();

      db.insert(aiRuns)
        .values([
          {
            id: "run-1",
            project_id: "proj-tok-1",
            role: "analis",
            stage: "analisis",
            model_id: "model-priced",
            status: "selesai",
            tokens_in: 500_000,
            tokens_out: 200_000,
            usage_estimated: 0,
            cost_estimate: null,
            started_at: now,
            finished_at: now,
          },
          {
            id: "run-2",
            project_id: "proj-tok-1",
            role: "router",
            stage: "analisis",
            model_id: "model-priced",
            status: "selesai",
            tokens_in: 500_000,
            tokens_out: 300_000,
            usage_estimated: 1,
            cost_estimate: null,
            started_at: now,
            finished_at: now,
          },
        ])
        .run();

      const stats = getProjectTokenStats(db, "proj-tok-1");
      expect(stats.tokensIn).toBe(1_000_000);
      expect(stats.tokensOut).toBe(500_000);
      expect(stats.totalTokens).toBe(1_500_000);
      expect(stats.estimated).toBe(true);
      expect(stats.costEstimate).toBeCloseTo(2.5, 6);
    } finally {
      closeDb();
      if (prev === undefined) {
        delete process.env.DATA_DIR;
      } else {
        process.env.DATA_DIR = prev;
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
