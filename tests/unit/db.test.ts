import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { createDbClient } from "@/server/db/client";
import {
  aiRuns,
  attachments,
  decisions,
  documents,
  features,
  loginAttempts,
  messages,
  planStepFeatures,
  planSteps,
  projects,
  promptBlocks,
  stackItems,
} from "@/server/db/schema";
import { runStartupTasks } from "@/server/db/startup";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const RUN_SCRIPT = path.join(PROJECT_ROOT, "scripts", "run.mjs");

const EXPECTED_TABLES = [
  "ai_runs",
  "attachments",
  "auth",
  "decisions",
  "documents",
  "features",
  "login_attempts",
  "messages",
  "models_cache",
  "plan_step_features",
  "plan_steps",
  "projects",
  "prompt_blocks",
  "settings",
  "stack_items",
];

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-db-test-"));
}

function migrateTempDir(dataDir: string): string {
  execFileSync(process.execPath, [MIGRATE_SCRIPT], {
    env: { ...process.env, DATA_DIR: dataDir },
    stdio: "pipe",
  });
  return path.join(dataDir, "rencanaku.db");
}

describe("database schema, migrations, and startup tasks", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("migrasi dari kosong membuat 15 tabel, mengisi PRAGMA user_version, dan menyetel pragma wajib", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);

    const dbPath = migrateTempDir(dataDir);
    // Menjalankan ulang migrasi harus idempoten
    migrateTempDir(dataDir);

    const { sqlite } = createDbClient(dbPath);
    try {
      const tableRows = sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations' ORDER BY name"
        )
        .all() as Array<{ name: string }>;

      const tableNames = tableRows.map((row) => row.name);
      expect(tableNames).toEqual(EXPECTED_TABLES);
      expect(tableNames).toHaveLength(15);

      const userVersion = Number(sqlite.pragma("user_version", { simple: true }));
      expect(userVersion).toBeGreaterThanOrEqual(1);

      const journalMode = String(
        sqlite.pragma("journal_mode", { simple: true })
      ).toLowerCase();
      expect(journalMode).toBe("wal");
      expect(Number(sqlite.pragma("busy_timeout", { simple: true }))).toBe(5000);
      expect(Number(sqlite.pragma("foreign_keys", { simple: true }))).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  it("menghapus proyek menghapus seluruh baris anak melalui CASCADE", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const dbPath = migrateTempDir(dataDir);
    const { db, sqlite } = createDbClient(dbPath);

    try {
      const now = new Date().toISOString();
      const projectId = "proj-cascade-1";

      db.insert(projects)
        .values({
          id: projectId,
          title: "Proyek Uji Cascade",
          stage: "analisis",
          created_at: now,
          updated_at: now,
        })
        .run();

      db.insert(messages)
        .values({
          id: "msg-1",
          project_id: projectId,
          role: "user",
          kind: "text",
          content_md: "Halo",
          seq: 1,
          created_at: now,
        })
        .run();

      db.insert(attachments)
        .values({
          id: "att-1",
          project_id: projectId,
          message_id: "msg-1",
          kind: "document",
          filename: "catatan.md",
          mime: "text/markdown",
          size_bytes: 12,
          path: "uploads/proj-cascade-1/att-1.md",
          token_estimate: 5,
          created_at: now,
        })
        .run();

      db.insert(features)
        .values({
          project_id: projectId,
          code: "F-001",
          name: "Fitur Satu",
          description: "Deskripsi fitur satu",
          category: "Inti",
          tier: "MVP",
          effort: "R",
          source: "user",
          selected: 1,
          locked: 0,
          position: 0,
          created_at: now,
        })
        .run();

      db.insert(decisions)
        .values({
          project_id: projectId,
          key: "description",
          value_json: JSON.stringify("uji"),
          updated_at: now,
        })
        .run();

      db.insert(stackItems)
        .values({
          id: "stack-1",
          project_id: projectId,
          layer: "Framework",
          name: "next",
          ecosystem: "npm",
          version: "16.5.3",
          reason: "Utama",
          verified: 1,
          verified_at: now,
          meta_json: "{}",
          position: 0,
        })
        .run();

      db.insert(documents)
        .values({
          id: "doc-1",
          project_id: projectId,
          type: "prd",
          content_md: "# PRD",
          status: "draf",
          generated_at: now,
          updated_at: now,
        })
        .run();

      db.insert(planSteps)
        .values({
          id: "step-1",
          project_id: projectId,
          code: "S-01",
          phase: "Fondasi",
          title: "Scaffold",
          goal: "Siap pakai",
          deliverable: "Repo",
          effort: "R",
          status: "menunggu",
          position: 0,
        })
        .run();

      db.insert(planStepFeatures)
        .values({ plan_step_id: "step-1", feature_code: "F-001" })
        .run();

      db.insert(promptBlocks)
        .values({
          id: "pb-1",
          project_id: projectId,
          plan_step_id: "step-1",
          kind: "step",
          step_no: 1,
          title: "Step 1",
          description: "Desc",
          content: "Konten",
          status: "belum",
          position: 0,
          created_at: now,
        })
        .run();

      db.insert(promptBlocks)
        .values({
          id: "pb-fix-1",
          project_id: projectId,
          plan_step_id: "step-1",
          parent_id: "pb-1",
          kind: "fix",
          step_no: 1,
          fix_no: 1,
          title: "Perbaikan 1",
          description: "Fix",
          content: "Perbaiki",
          status: "belum",
          position: 1,
          created_at: now,
        })
        .run();

      db.insert(aiRuns)
        .values({
          id: "run-1",
          project_id: projectId,
          role: "analis",
          stage: "analisis",
          model_id: "model-x",
          status: "selesai",
          started_at: now,
          finished_at: now,
        })
        .run();

      db.delete(projects).where(eq(projects.id, projectId)).run();

      expect(db.select().from(messages).all()).toHaveLength(0);
      expect(db.select().from(attachments).all()).toHaveLength(0);
      expect(db.select().from(features).all()).toHaveLength(0);
      expect(db.select().from(decisions).all()).toHaveLength(0);
      expect(db.select().from(stackItems).all()).toHaveLength(0);
      expect(db.select().from(documents).all()).toHaveLength(0);
      expect(db.select().from(planSteps).all()).toHaveLength(0);
      expect(db.select().from(planStepFeatures).all()).toHaveLength(0);
      expect(db.select().from(promptBlocks).all()).toHaveLength(0);
      expect(db.select().from(aiRuns).all()).toHaveLength(0);
    } finally {
      sqlite.close();
    }
  });

  it("tugas startup mengubah run berjalan menjadi gagal dan membersihkan draf lampiran serta login_attempts lama", () => {
    const stdoutSpy = vi
      .spyOn(process.stdout, "write")
      .mockImplementation(() => true);

    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const outsideDir = createTempDir();
    tempDirs.push(outsideDir);

    const dbPath = migrateTempDir(dataDir);
    const { db, sqlite } = createDbClient(dbPath);

    try {
      const now = new Date("2026-12-20T12:00:00.000Z");
      const oldIso = new Date(now.getTime() - 25 * 60 * 60 * 1000).toISOString();
      const recentIso = new Date(
        now.getTime() - 2 * 60 * 60 * 1000
      ).toISOString();

      const oldDraftRel = path.join("uploads", "_draft", "old.webp");
      const recentDraftRel = path.join("uploads", "_draft", "recent.webp");
      const outsideFile = path.join(outsideDir, "keep-me.txt");
      const traversalRel = path.relative(dataDir, outsideFile);

      fs.mkdirSync(path.join(dataDir, "uploads", "_draft"), { recursive: true });
      fs.writeFileSync(path.join(dataDir, oldDraftRel), "old-file");
      fs.writeFileSync(path.join(dataDir, recentDraftRel), "recent-file");
      fs.writeFileSync(outsideFile, "outside-secret");

      db.insert(projects)
        .values({
          id: "proj-run",
          title: "Proyek Berjalan",
          stage: "analisis",
          running_run_id: "run-active",
          created_at: oldIso,
          updated_at: recentIso,
        })
        .run();

      db.insert(aiRuns)
        .values([
          {
            id: "run-active",
            project_id: "proj-run",
            role: "analis",
            stage: "analisis",
            model_id: "gpt-test",
            status: "berjalan",
            started_at: recentIso,
          },
          {
            id: "run-done",
            project_id: "proj-run",
            role: "analis",
            stage: "analisis",
            model_id: "gpt-test",
            status: "selesai",
            started_at: oldIso,
            finished_at: oldIso,
          },
        ])
        .run();

      db.insert(attachments)
        .values([
          {
            id: "draft-old",
            project_id: null,
            message_id: null,
            kind: "image",
            filename: "old.webp",
            mime: "image/webp",
            size_bytes: 8,
            path: oldDraftRel,
            token_estimate: 10,
            created_at: oldIso,
          },
          {
            id: "draft-traversal",
            project_id: null,
            message_id: null,
            kind: "document",
            filename: "evil.txt",
            mime: "text/plain",
            size_bytes: 10,
            path: traversalRel,
            token_estimate: 5,
            created_at: oldIso,
          },
          {
            id: "draft-recent",
            project_id: null,
            message_id: null,
            kind: "image",
            filename: "recent.webp",
            mime: "image/webp",
            size_bytes: 11,
            path: recentDraftRel,
            token_estimate: 10,
            created_at: recentIso,
          },
          {
            id: "attached-old",
            project_id: "proj-run",
            message_id: null,
            kind: "document",
            filename: "keep.md",
            mime: "text/markdown",
            size_bytes: 20,
            path: "uploads/proj-run/keep.md",
            token_estimate: 10,
            created_at: oldIso,
          },
        ])
        .run();

      db.insert(loginAttempts)
        .values([
          { ip: "127.0.0.1", success: 0, at: oldIso },
          { ip: "127.0.0.1", success: 1, at: recentIso },
        ])
        .run();

      const summary = runStartupTasks(db, dataDir, { now });

      expect(summary.failedRuns).toBe(1);
      expect(summary.clearedProjects).toBe(1);
      expect(summary.deletedDraftAttachments).toBe(2);
      expect(summary.deletedDraftFiles).toBe(1);
      expect(summary.deletedLoginAttempts).toBe(1);

      const activeRun = db
        .select()
        .from(aiRuns)
        .where(eq(aiRuns.id, "run-active"))
        .get();
      expect(activeRun?.status).toBe("gagal");
      expect(activeRun?.finished_at).toBe(now.toISOString());

      const doneRun = db
        .select()
        .from(aiRuns)
        .where(eq(aiRuns.id, "run-done"))
        .get();
      expect(doneRun?.status).toBe("selesai");

      const projectRow = db
        .select()
        .from(projects)
        .where(eq(projects.id, "proj-run"))
        .get();
      expect(projectRow?.running_run_id).toBeNull();

      expect(fs.existsSync(path.join(dataDir, oldDraftRel))).toBe(false);
      expect(fs.existsSync(path.join(dataDir, recentDraftRel))).toBe(true);
      expect(fs.existsSync(outsideFile)).toBe(true);

      const remainingAttachments = db.select().from(attachments).all();
      expect(remainingAttachments.map((item) => item.id).sort()).toEqual([
        "attached-old",
        "draft-recent",
      ]);

      const remainingAttempts = db.select().from(loginAttempts).all();
      expect(remainingAttempts).toHaveLength(1);
      expect(remainingAttempts[0]?.at).toBe(recentIso);

      expect(stdoutSpy).toHaveBeenCalled();
    } finally {
      sqlite.close();
    }
  });

  it("endpoint GET /api/health membalas status ok dan versi aplikasi", async () => {
    const response = await healthGet();
    expect(response.status).toBe(200);
    const body = (await response.json()) as { status: string; version: string };
    expect(body.status).toBe("ok");
    expect(body.version).toBe("0.1.0");
  });

  it("helper scripts/run.mjs memvalidasi versi Node dan membuat data/.secret tanpa menimpa rahasia lama", () => {
    const dataDir = createTempDir();
    tempDirs.push(dataDir);

    const scriptCheck = `
      import fs from "node:fs";
      import { pathToFileURL } from "node:url";
      const mod = await import(pathToFileURL(${JSON.stringify(RUN_SCRIPT)}).href);
      const low = mod.checkNodeVersion("20.11.0", ">=22.0.0 <25");
      const ok22 = mod.checkNodeVersion("22.24.0", ">=22.0.0 <25");
      const ok24 = mod.checkNodeVersion("24.0.0", ">=22.0.0 <25");
      const tooHigh = mod.checkNodeVersion("25.0.0", ">=22.0.0 <25");
      const first = mod.ensureSecretFile(${JSON.stringify(dataDir)});
      const secret1 = fs.readFileSync(first.secretPath, "utf8").trim();
      const second = mod.ensureSecretFile(${JSON.stringify(dataDir)});
      const secret2 = fs.readFileSync(first.secretPath, "utf8").trim();
      const mode = fs.statSync(first.secretPath).mode & 0o777;
      console.log(JSON.stringify({ low, ok22, ok24, tooHigh, created1: first.created, created2: second.created, same: secret1 === secret2, byteLen: Buffer.from(secret1, "base64url").length, mode }));
    `;

    const envWithoutSecret = { ...process.env };
    delete envWithoutSecret.APP_SECRET;

    const raw = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", scriptCheck],
      { env: envWithoutSecret, encoding: "utf8" }
    );
    const result = JSON.parse(raw.trim()) as {
      low: { ok: boolean; message: string };
      ok22: { ok: boolean };
      ok24: { ok: boolean };
      tooHigh: { ok: boolean };
      created1: boolean;
      created2: boolean;
      same: boolean;
      byteLen: number;
      mode: number;
    };

    expect(result.low.ok).toBe(false);
    expect(result.low.message).toContain(">=22.0.0 <25");
    expect(result.ok22.ok).toBe(true);
    expect(result.ok24.ok).toBe(true);
    expect(result.tooHigh.ok).toBe(false);
    expect(result.created1).toBe(true);
    expect(result.created2).toBe(false);
    expect(result.same).toBe(true);
    expect(result.byteLen).toBe(32);
    expect(result.mode).toBe(0o600);
  });

  it("resolveDataDir memakai APP_DIR bila DATA_DIR tidak diatur", async () => {
    const { resolveDataDir } = await import("@/server/db/client");
    const originalDataDir = process.env.DATA_DIR;
    const originalAppDir = process.env.APP_DIR;
    const tempRoot = createTempDir();
    tempDirs.push(tempRoot);

    fs.writeFileSync(path.join(tempRoot, "package.json"), "{}");
    fs.mkdirSync(path.join(tempRoot, "drizzle"));

    try {
      delete process.env.DATA_DIR;
      process.env.APP_DIR = tempRoot;
      expect(resolveDataDir()).toBe(path.join(tempRoot, "data"));

      process.env.DATA_DIR = "/tmp/explicit-data-dir";
      expect(resolveDataDir()).toBe(path.resolve("/tmp/explicit-data-dir"));
    } finally {
      if (originalDataDir === undefined) {
        delete process.env.DATA_DIR;
      } else {
        process.env.DATA_DIR = originalDataDir;
      }
      if (originalAppDir === undefined) {
        delete process.env.APP_DIR;
      } else {
        process.env.APP_DIR = originalAppDir;
      }
    }
  });

  it("ensureDatabaseMigrated memigrasi database kosong secara otomatis dan idempoten", async () => {
    const { ensureDatabaseMigrated } = await import("@/server/db/client");
    const dataDir = createTempDir();
    tempDirs.push(dataDir);
    const dbPath = path.join(dataDir, "rencanaku.db");

    const { db, sqlite } = createDbClient(dbPath);
    try {
      expect(ensureDatabaseMigrated(sqlite, db)).toBe(true);
      expect(ensureDatabaseMigrated(sqlite, db)).toBe(false);

      const tableRows = sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations' ORDER BY name"
        )
        .all() as Array<{ name: string }>;

      expect(tableRows.map((row) => row.name)).toEqual(EXPECTED_TABLES);
      expect(Number(sqlite.pragma("user_version", { simple: true }))).toBe(1);
    } finally {
      sqlite.close();
    }
  });
});
