import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import {
  GET as projectListGet,
  POST as projectCreatePost,
} from "@/app/api/projects/route";
import {
  DELETE as projectDelete,
  GET as projectDetailGet,
  PATCH as projectPatch,
} from "@/app/api/projects/[id]/route";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { resolveProjectUploadsDir } from "@/server/db/projects";
import {
  aiRuns,
  attachments,
  decisions,
  documents,
  features,
  messages,
  planStepFeatures,
  planSteps,
  projects,
  promptBlocks,
  stackItems,
} from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");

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
    rawBody?: string;
    cookie?: string;
    origin?: string;
  } = {}
): Request {
  const parsed = new URL(url);
  const method = options.method ?? "GET";
  const headers = new Headers();
  headers.set("host", parsed.host);

  if (method !== "GET" && method !== "DELETE") {
    headers.set("content-type", "application/json");
  }
  if (method !== "GET") {
    headers.set("origin", options.origin ?? parsed.origin);
  }
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }

  return new Request(url, {
    method,
    headers,
    body:
      options.rawBody !== undefined
        ? options.rawBody
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
  });
}

function paramsFor(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

describe("integrasi CRUD proyek dan cascade", () => {
  let dataDir = "";
  let sessionCookie = "";
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-proj-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "projects-integration-secret-at-least-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    const setupRes = await setupPost(
      makeRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-proyek-123", confirm: "password-proyek-123" },
      })
    );
    expect(setupRes.status).toBe(201);
    sessionCookie = extractSessionCookie(setupRes);
    expect(sessionCookie).toContain(`${SESSION_COOKIE_NAME}=`);
  });

  afterEach(() => {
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

  it("mewajibkan sesi dan memeriksa Origin pada seluruh endpoint proyek", async () => {
    expect(
      (await projectListGet(makeRequest("http://127.0.0.1:3000/api/projects")))
        .status
    ).toBe(401);

    expect(
      (
        await projectCreatePost(
          makeRequest("http://127.0.0.1:3000/api/projects", {
            method: "POST",
            body: { title: "Tanpa sesi" },
          })
        )
      ).status
    ).toBe(401);

    expect(
      (
        await projectDetailGet(
          makeRequest("http://127.0.0.1:3000/api/projects/abc"),
          paramsFor("abc")
        )
      ).status
    ).toBe(401);

    expect(
      (
        await projectPatch(
          makeRequest("http://127.0.0.1:3000/api/projects/abc", {
            method: "PATCH",
            body: { title: "Baru" },
          }),
          paramsFor("abc")
        )
      ).status
    ).toBe(401);

    expect(
      (
        await projectDelete(
          makeRequest("http://127.0.0.1:3000/api/projects/abc", {
            method: "DELETE",
          }),
          paramsFor("abc")
        )
      ).status
    ).toBe(401);

    // Origin salah harus 403
    expect(
      (
        await projectCreatePost(
          makeRequest("http://127.0.0.1:3000/api/projects", {
            method: "POST",
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: { title: "Origin salah" },
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await projectPatch(
          makeRequest("http://127.0.0.1:3000/api/projects/abc", {
            method: "PATCH",
            cookie: sessionCookie,
            origin: "https://evil.example",
            body: { title: "Origin salah" },
          }),
          paramsFor("abc")
        )
      ).status
    ).toBe(403);

    expect(
      (
        await projectDelete(
          makeRequest("http://127.0.0.1:3000/api/projects/abc", {
            method: "DELETE",
            cookie: sessionCookie,
            origin: "https://evil.example",
          }),
          paramsFor("abc")
        )
      ).status
    ).toBe(403);
  });

  it("memvalidasi judul proyek (1-120 karakter) dan mengembalikan 422 pada input tidak valid", async () => {
    const emptyRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { title: "   " },
      })
    );
    expect(emptyRes.status).toBe(422);
    const emptyJson = (await emptyRes.json()) as {
      error: { code: string; fieldErrors?: Record<string, string[]> };
    };
    expect(emptyJson.error.code).toBe("VALIDATION");
    expect(emptyJson.error.fieldErrors?.title).toBeDefined();

    const longRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { title: "a".repeat(121) },
      })
    );
    expect(longRes.status).toBe(422);

    const badJsonRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        rawBody: "{tidak valid",
      })
    );
    expect(badJsonRes.status).toBe(422);
  });

  it("membuat, mengurutkan updated_at menurun, membaca detail, dan mengganti nama proyek", async () => {
    const firstRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { title: "  Proyek Pertama  " },
      })
    );
    expect(firstRes.status).toBe(201);
    const firstBody = (await firstRes.json()) as {
      projectId: string;
      project: { id: string; title: string; stage: string; updated_at: string };
    };
    expect(firstBody.project.title).toBe("Proyek Pertama");
    expect(firstBody.project.stage).toBe("analisis");
    expect(firstBody.projectId).toBe(firstBody.project.id);

    const secondRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { title: "Proyek Kedua" },
      })
    );
    const secondBody = (await secondRes.json()) as { projectId: string };

    // Paksa timestamp berbeda agar urutan deterministik
    const db = getDb();
    db.update(projects)
      .set({ updated_at: "2026-12-01T10:00:00.000Z" })
      .where(eq(projects.id, firstBody.projectId))
      .run();
    db.update(projects)
      .set({ updated_at: "2026-12-10T10:00:00.000Z" })
      .where(eq(projects.id, secondBody.projectId))
      .run();

    const listRes = await projectListGet(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
      })
    );
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as {
      projects: Array<{ id: string; title: string; stage: string; updated_at: string }>;
    };
    expect(listBody.projects.map((p) => p.id)).toEqual([
      secondBody.projectId,
      firstBody.projectId,
    ]);

    // Rename proyek pertama -> updated_at terbaru sehingga naik ke urutan pertama
    const patchRes = await projectPatch(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${firstBody.projectId}`,
        {
          method: "PATCH",
          cookie: sessionCookie,
          body: { title: "Proyek Pertama Diubah" },
        }
      ),
      paramsFor(firstBody.projectId)
    );
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      project: { id: string; title: string; updated_at: string };
    };
    expect(patchBody.project.title).toBe("Proyek Pertama Diubah");
    expect(Date.parse(patchBody.project.updated_at)).toBeGreaterThan(
      Date.parse("2026-12-10T10:00:00.000Z")
    );

    const reorderedRes = await projectListGet(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        cookie: sessionCookie,
      })
    );
    const reorderedBody = (await reorderedRes.json()) as {
      projects: Array<{ id: string }>;
    };
    expect(reorderedBody.projects.map((p) => p.id)).toEqual([
      firstBody.projectId,
      secondBody.projectId,
    ]);

    // Detail proyek
    const detailRes = await projectDetailGet(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${firstBody.projectId}`,
        { cookie: sessionCookie }
      ),
      paramsFor(firstBody.projectId)
    );
    expect(detailRes.status).toBe(200);
    const detailBody = (await detailRes.json()) as {
      project: { id: string; title: string };
      messages: unknown[];
      features: unknown[];
      stack: unknown[];
      documents: unknown[];
      totalTokens: number;
    };
    expect(detailBody.project.title).toBe("Proyek Pertama Diubah");
    expect(detailBody.messages).toEqual([]);
    expect(detailBody.features).toEqual([]);
    expect(detailBody.stack).toEqual([]);
    expect(detailBody.documents).toEqual([]);
    expect(detailBody.totalTokens).toBe(0);

    // 404 untuk ID tidak ada
    const notFoundGet = await projectDetailGet(
      makeRequest("http://127.0.0.1:3000/api/projects/tidak-ada", {
        cookie: sessionCookie,
      }),
      paramsFor("tidak-ada")
    );
    expect(notFoundGet.status).toBe(404);

    const notFoundPatch = await projectPatch(
      makeRequest("http://127.0.0.1:3000/api/projects/tidak-ada", {
        method: "PATCH",
        cookie: sessionCookie,
        body: { title: "Baru" },
      }),
      paramsFor("tidak-ada")
    );
    expect(notFoundPatch.status).toBe(404);

    const invalidPatch = await projectPatch(
      makeRequest(
        `http://127.0.0.1:3000/api/projects/${firstBody.projectId}`,
        {
          method: "PATCH",
          cookie: sessionCookie,
          body: { title: "" },
        }
      ),
      paramsFor(firstBody.projectId)
    );
    expect(invalidPatch.status).toBe(422);
  });

  it("menghapus proyek beserta seluruh baris anak (CASCADE) dan folder uploads tanpa menyentuh proyek lain", async () => {
    const targetRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { title: "Proyek Target Hapus" },
      })
    );
    const { projectId: targetId } = (await targetRes.json()) as {
      projectId: string;
    };

    const keeperRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { title: "Proyek Disimpan" },
      })
    );
    const { projectId: keeperId } = (await keeperRes.json()) as {
      projectId: string;
    };

    const nowIso = new Date().toISOString();
    const db = getDb();

    // Isi seluruh tabel anak untuk proyek target
    db.insert(messages)
      .values({
        id: "msg-target-1",
        project_id: targetId,
        role: "user",
        kind: "text",
        content_md: "Halo",
        seq: 1,
        created_at: nowIso,
      })
      .run();

    db.insert(attachments)
      .values({
        id: "att-target-1",
        project_id: targetId,
        message_id: "msg-target-1",
        kind: "document",
        filename: "catatan.md",
        mime: "text/markdown",
        size_bytes: 12,
        path: `uploads/${targetId}/att-target-1.md`,
        created_at: nowIso,
      })
      .run();

    db.insert(features)
      .values({
        project_id: targetId,
        code: "F-001",
        name: "Autentikasi",
        description: "Masuk dengan password",
        category: "Akses",
        tier: "MVP",
        effort: "R",
        source: "user",
        selected: 1,
        created_at: nowIso,
      })
      .run();

    db.insert(decisions)
      .values({
        project_id: targetId,
        key: "description",
        value_json: JSON.stringify("Aplikasi uji"),
        updated_at: nowIso,
      })
      .run();

    db.insert(stackItems)
      .values({
        id: "stack-target-1",
        project_id: targetId,
        layer: "Framework",
        name: "next",
        ecosystem: "npm",
        version: "16.5.3",
        reason: "Fullstack",
        verified: 1,
        verified_at: nowIso,
      })
      .run();

    db.insert(documents)
      .values({
        id: "doc-target-1",
        project_id: targetId,
        type: "prd",
        content_md: "# PRD",
        status: "draf",
        generated_at: nowIso,
        updated_at: nowIso,
      })
      .run();

    db.insert(planSteps)
      .values({
        id: "step-target-1",
        project_id: targetId,
        code: "S-01",
        phase: "Fondasi",
        title: "Scaffold",
        goal: "Siapkan repo",
        deliverable: "Repo siap",
        effort: "R",
      })
      .run();

    db.insert(planStepFeatures)
      .values({
        plan_step_id: "step-target-1",
        feature_code: "F-001",
      })
      .run();

    db.insert(promptBlocks)
      .values({
        id: "prompt-target-1",
        project_id: targetId,
        plan_step_id: "step-target-1",
        kind: "step",
        step_no: 1,
        title: "Step 1",
        description: "Deskripsi",
        content: "Isi prompt",
        status: "belum",
        created_at: nowIso,
      })
      .run();

    db.insert(promptBlocks)
      .values({
        id: "prompt-fix-1",
        project_id: targetId,
        parent_id: "prompt-target-1",
        kind: "fix",
        step_no: 1,
        fix_no: 1,
        title: "Perbaikan 1",
        description: "Deskripsi perbaikan",
        content: "Isi perbaikan",
        status: "belum",
        created_at: nowIso,
      })
      .run();

    db.insert(aiRuns)
      .values({
        id: "run-target-1",
        project_id: targetId,
        role: "analis",
        stage: "analisis",
        model_id: "gpt-4.1",
        status: "selesai",
        tokens_in: 120,
        tokens_out: 30,
        started_at: nowIso,
        finished_at: nowIso,
      })
      .run();

    // Buat folder uploads target & keeper
    const targetUploadDir = path.join(dataDir, "uploads", targetId);
    const keeperUploadDir = path.join(dataDir, "uploads", keeperId);
    fs.mkdirSync(targetUploadDir, { recursive: true });
    fs.mkdirSync(keeperUploadDir, { recursive: true });
    fs.writeFileSync(path.join(targetUploadDir, "att-target-1.md"), "# catatan");
    fs.writeFileSync(path.join(keeperUploadDir, "keep.md"), "# simpan");

    // Verifikasi detail proyek menghitung totalTokens
    const detailBefore = await projectDetailGet(
      makeRequest(`http://127.0.0.1:3000/api/projects/${targetId}`, {
        cookie: sessionCookie,
      }),
      paramsFor(targetId)
    );
    const detailJson = (await detailBefore.json()) as {
      totalTokens: number;
      messages: unknown[];
      features: unknown[];
      stack: unknown[];
      documents: unknown[];
    };
    expect(detailJson.totalTokens).toBe(150);
    expect(detailJson.messages).toHaveLength(1);
    expect(detailJson.features).toHaveLength(1);
    expect(detailJson.stack).toHaveLength(1);
    expect(detailJson.documents).toHaveLength(1);

    // Hapus proyek target
    const deleteRes = await projectDelete(
      makeRequest(`http://127.0.0.1:3000/api/projects/${targetId}`, {
        method: "DELETE",
        cookie: sessionCookie,
      }),
      paramsFor(targetId)
    );
    expect(deleteRes.status).toBe(204);

    // Pastikan semua baris anak terhapus (CASCADE)
    expect(
      db.select().from(projects).where(eq(projects.id, targetId)).all()
    ).toHaveLength(0);
    expect(
      db.select().from(messages).where(eq(messages.project_id, targetId)).all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(attachments)
        .where(eq(attachments.project_id, targetId))
        .all()
    ).toHaveLength(0);
    expect(
      db.select().from(features).where(eq(features.project_id, targetId)).all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(decisions)
        .where(eq(decisions.project_id, targetId))
        .all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(stackItems)
        .where(eq(stackItems.project_id, targetId))
        .all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(documents)
        .where(eq(documents.project_id, targetId))
        .all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(planSteps)
        .where(eq(planSteps.project_id, targetId))
        .all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(planStepFeatures)
        .where(eq(planStepFeatures.plan_step_id, "step-target-1"))
        .all()
    ).toHaveLength(0);
    expect(
      db
        .select()
        .from(promptBlocks)
        .where(eq(promptBlocks.project_id, targetId))
        .all()
    ).toHaveLength(0);
    expect(
      db.select().from(aiRuns).where(eq(aiRuns.project_id, targetId)).all()
    ).toHaveLength(0);

    // Folder lampiran target terhapus, folder keeper tetap aman
    expect(fs.existsSync(targetUploadDir)).toBe(false);
    expect(fs.existsSync(path.join(keeperUploadDir, "keep.md"))).toBe(true);
    expect(
      db.select().from(projects).where(eq(projects.id, keeperId)).all()
    ).toHaveLength(1);

    // Hapus ulang harus 404
    const secondDelete = await projectDelete(
      makeRequest(`http://127.0.0.1:3000/api/projects/${targetId}`, {
        method: "DELETE",
        cookie: sessionCookie,
      }),
      paramsFor(targetId)
    );
    expect(secondDelete.status).toBe(404);
  });

  it("menolak path traversal pada ID proyek dan menjaga batas folder uploads", async () => {
    const sentinel = path.join(dataDir, "sentinel.txt");
    fs.writeFileSync(sentinel, "jangan-hapus");

    expect(resolveProjectUploadsDir("../sentinel.txt", dataDir)).toBeNull();
    expect(resolveProjectUploadsDir("a/b", dataDir)).toBeNull();
    expect(resolveProjectUploadsDir("..", dataDir)).toBeNull();

    const traversalDelete = await projectDelete(
      makeRequest("http://127.0.0.1:3000/api/projects/..%2Fsentinel.txt", {
        method: "DELETE",
        cookie: sessionCookie,
      }),
      paramsFor("../sentinel.txt")
    );
    expect(traversalDelete.status).toBe(404);
    expect(fs.existsSync(sentinel)).toBe(true);
  });

  it("membuat proyek dan pesan pertama dari payload prompt dengan syarat gateway terkonfigurasi", async () => {
    // Tanpa gateway -> 409 GATEWAY_NOT_CONFIGURED
    const noGatewayRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Aplikasi pencatat keuangan keluarga harian",
          attachmentIds: [],
          modelId: "gpt-4o-mini",
        },
      })
    );
    expect(noGatewayRes.status).toBe(409);
    const noGatewayJson = (await noGatewayRes.json()) as {
      error: { code: string };
    };
    expect(noGatewayJson.error.code).toBe("GATEWAY_NOT_CONFIGURED");

    // Atur gateway terlebih dahulu
    updateSettings(getDb(), {
      gateway: { name: "Gateway Tes", baseUrl: "http://127.0.0.1:4000/v1" },
    });

    // Validasi 422: teks kosong, > 20.000 karakter, dan > 10 lampiran
    const emptyPromptRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: { text: "   ", attachmentIds: [], modelId: "gpt-4o-mini" },
      })
    );
    expect(emptyPromptRes.status).toBe(422);

    const tooLongPromptRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "a".repeat(20001),
          attachmentIds: [],
          modelId: "gpt-4o-mini",
        },
      })
    );
    expect(tooLongPromptRes.status).toBe(422);

    const tooManyAttachmentsRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Prompt valid",
          attachmentIds: Array.from({ length: 11 }, (_, idx) => `att-${idx}`),
          modelId: "gpt-4o-mini",
        },
      })
    );
    expect(tooManyAttachmentsRes.status).toBe(422);

    // Payload prompt valid -> 201 { projectId, project } + pesan pertama
    const longPrompt =
      "Bangun aplikasi pencatat keuangan keluarga lengkap dengan kategori anggaran bulanan dan laporan kas";
    const createRes = await projectCreatePost(
      makeRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: longPrompt,
          attachmentIds: [],
          modelId: "gpt-4o-mini",
        },
      })
    );
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      projectId: string;
      project: { id: string; title: string; stage: string; model_id: string | null };
    };
    expect(createdBody.projectId).toBe(createdBody.project.id);
    expect(createdBody.project.stage).toBe("analisis");
    expect(createdBody.project.model_id).toBe("gpt-4o-mini");
    expect(createdBody.project.title).toBe(longPrompt.slice(0, 40).trim());
    expect(createdBody.project.title.length).toBeLessThanOrEqual(40);

    const storedMessages = getDb()
      .select()
      .from(messages)
      .where(eq(messages.project_id, createdBody.projectId))
      .all();
    expect(storedMessages).toHaveLength(1);
    expect(storedMessages[0]?.seq).toBe(1);
    expect(storedMessages[0]?.role).toBe("user");
    expect(storedMessages[0]?.kind).toBe("text");
    expect(storedMessages[0]?.content_md).toBe(longPrompt);
    expect(storedMessages[0]?.model_id).toBe("gpt-4o-mini");
  });
});
