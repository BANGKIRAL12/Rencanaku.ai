import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { POST as attachmentUploadPost } from "@/app/api/attachments/route";
import {
  DELETE as attachmentDelete,
  GET as attachmentGet,
} from "@/app/api/attachments/[id]/route";
import { POST as projectCreatePost } from "@/app/api/projects/route";
import { DELETE as projectDelete } from "@/app/api/projects/[id]/route";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb, getDb } from "@/server/db/client";
import { syncModelsCache } from "@/server/db/models";
import { attachments, messages } from "@/server/db/schema";
import { updateSettings } from "@/server/db/settings";
import { ATTACHMENT_LIMITS, type AttachmentSummary } from "@/types/attachments";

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

function makeJsonRequest(
  url: string,
  options: {
    method?: string;
    body?: unknown;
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
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function makeUploadRequest(
  file: File,
  options: {
    cookie?: string;
    origin?: string;
    modelId?: string;
    frameGroup?: string;
    frameLabel?: string;
  } = {}
): Request {
  const url = "http://127.0.0.1:3000/api/attachments";
  const parsed = new URL(url);
  const formData = new FormData();
  formData.append("file", file);
  if (options.modelId) {
    formData.append("modelId", options.modelId);
  }
  if (options.frameGroup) {
    formData.append("frameGroup", options.frameGroup);
  }
  if (options.frameLabel) {
    formData.append("frameLabel", options.frameLabel);
  }

  const headers = new Headers();
  headers.set("host", parsed.host);
  headers.set("origin", options.origin ?? parsed.origin);
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  return new Request(url, {
    method: "POST",
    headers,
    body: formData,
  });
}

function paramsFor(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

/**
 * Membangun PDF minimal valid tanpa dependensi tambahan.
 */
function buildMinimalPdf(streamContent: string): Buffer {
  const streamBytes = Buffer.from(streamContent, "utf8");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefStart = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i] ?? 0).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

function buildTextPdf(text: string): Buffer {
  const escaped = text.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
  return buildMinimalPdf(`BT /F1 12 Tf 20 80 Td (${escaped}) Tj ET`);
}

function buildEmptyPdf(): Buffer {
  return buildMinimalPdf("q Q");
}

describe("integrasi lampiran, ekstraksi, kompresi, dan pemindahan draf", () => {
  let dataDir = "";
  let sessionCookie = "";
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-att-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "attachments-integration-secret-at-least-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    const setupRes = await setupPost(
      makeJsonRequest("http://127.0.0.1:3000/api/auth/setup", {
        method: "POST",
        body: { password: "password-lampiran-123", confirm: "password-lampiran-123" },
      })
    );
    expect(setupRes.status).toBe(201);
    sessionCookie = extractSessionCookie(setupRes);

    const db = getDb();
    updateSettings(db, {
      gateway: { name: "Gateway Tes", baseUrl: "http://127.0.0.1:4000/v1" },
    });
    syncModelsCache(db, [
      { id: "vision-model", label: "Model Vision", supportsImage: true },
      { id: "text-model", label: "Model Teks", supportsImage: false },
    ]);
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

  it("mewajibkan sesi dan memeriksa Origin pada endpoint lampiran", async () => {
    const file = new File(["halo"], "catatan.txt", { type: "text/plain" });
    expect((await attachmentUploadPost(makeUploadRequest(file))).status).toBe(401);
    expect(
      (
        await attachmentGet(
          makeJsonRequest("http://127.0.0.1:3000/api/attachments/abc"),
          paramsFor("abc")
        )
      ).status
    ).toBe(401);
    expect(
      (
        await attachmentDelete(
          makeJsonRequest("http://127.0.0.1:3000/api/attachments/abc", {
            method: "DELETE",
          }),
          paramsFor("abc")
        )
      ).status
    ).toBe(401);

    expect(
      (
        await attachmentUploadPost(
          makeUploadRequest(file, {
            cookie: sessionCookie,
            origin: "https://evil.example",
          })
        )
      ).status
    ).toBe(403);
    expect(
      (
        await attachmentDelete(
          makeJsonRequest("http://127.0.0.1:3000/api/attachments/abc", {
            method: "DELETE",
            cookie: sessionCookie,
            origin: "https://evil.example",
          }),
          paramsFor("abc")
        )
      ).status
    ).toBe(403);
  });

  it("mengompres screenshot >= 8 MB menjadi WebP di _draft lalu memindahkannya ke folder proyek saat pesan dikirim", async () => {
    const width = 2000;
    const height = 1500;
    // Noise acak menghasilkan PNG besar (>= 8 MB) mirip screenshot detail tinggi.
    const noisyRaw = crypto.randomBytes(width * height * 3);
    const largePng = await sharp(noisyRaw, {
      raw: { width, height, channels: 3 },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();
    expect(largePng.byteLength).toBeGreaterThanOrEqual(8 * 1024 * 1024);

    const file = new File([new Uint8Array(largePng)], "screenshot-penting.png", {
      type: "image/png",
    });

    const uploadRes = await attachmentUploadPost(
      makeUploadRequest(file, {
        cookie: sessionCookie,
        modelId: "vision-model",
      })
    );
    expect(uploadRes.status).toBe(201);
    const { attachment } = (await uploadRes.json()) as {
      attachment: AttachmentSummary;
    };

    expect(attachment.kind).toBe("image");
    expect(attachment.mime).toBe("image/webp");
    expect(attachment.project_id).toBeNull();
    expect(attachment.message_id).toBeNull();
    expect(attachment.filename).toBe("screenshot-penting.png");
    expect(attachment.size_bytes).toBeLessThan(largePng.byteLength);
    expect(attachment.token_estimate).toBeGreaterThan(0);
    expect(attachment.thumb_url).toBe(`/api/attachments/${attachment.id}?thumb=1`);

    const db = getDb();
    const draftRow = db
      .select()
      .from(attachments)
      .where(eq(attachments.id, attachment.id))
      .get();
    expect(draftRow).toBeDefined();
    expect(draftRow?.path.startsWith("uploads/_draft/")).toBe(true);
    expect(draftRow?.path.endsWith(".webp")).toBe(true);
    expect(draftRow?.path).not.toContain("screenshot-penting");

    const draftDiskPath = path.join(dataDir, draftRow!.path);
    expect(fs.existsSync(draftDiskPath)).toBe(true);

    const savedMeta = await sharp(draftDiskPath).metadata();
    expect(savedMeta.format).toBe("webp");
    expect(Math.max(savedMeta.width ?? 0, savedMeta.height ?? 0)).toBeLessThanOrEqual(1600);

    // Ambil penuh dan thumbnail
    const fullGet = await attachmentGet(
      makeJsonRequest(`http://127.0.0.1:3000/api/attachments/${attachment.id}`, {
        cookie: sessionCookie,
      }),
      paramsFor(attachment.id)
    );
    expect(fullGet.status).toBe(200);
    expect(fullGet.headers.get("content-type")).toBe("image/webp");
    expect(fullGet.headers.get("x-content-type-options")).toBe("nosniff");

    const thumbGet = await attachmentGet(
      makeJsonRequest(
        `http://127.0.0.1:3000/api/attachments/${attachment.id}?thumb=1`,
        { cookie: sessionCookie }
      ),
      paramsFor(attachment.id)
    );
    expect(thumbGet.status).toBe(200);
    expect(thumbGet.headers.get("content-type")).toBe("image/webp");
    const thumbBuf = Buffer.from(await thumbGet.arrayBuffer());
    const thumbMeta = await sharp(thumbBuf).metadata();
    expect(thumbMeta.width).toBe(80);
    expect(thumbMeta.height).toBe(80);

    // Model teks saja tidak boleh mengirim gambar yang sudah terlampir
    const blockedRes = await projectCreatePost(
      makeJsonRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Analisis screenshot ini",
          attachmentIds: [attachment.id],
          modelId: "text-model",
        },
      })
    );
    expect(blockedRes.status).toBe(422);
    const blockedJson = (await blockedRes.json()) as {
      error: { code: string; message: string };
    };
    expect(blockedJson.error.code).toBe("MODEL_UNSUPPORTED_INPUT");
    expect(blockedJson.error.message).toContain(
      "Hapus gambar atau pilih model yang mendukung gambar"
    );
    // Draf harus tetap di _draft setelah penolakan
    expect(fs.existsSync(draftDiskPath)).toBe(true);

    // Kirim dengan model vision -> pindah ke uploads/<projectId>/
    const projectRes = await projectCreatePost(
      makeJsonRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Analisis screenshot ini",
          attachmentIds: [attachment.id],
          modelId: "vision-model",
        },
      })
    );
    expect(projectRes.status).toBe(201);
    const { projectId } = (await projectRes.json()) as { projectId: string };

    const movedRow = db
      .select()
      .from(attachments)
      .where(eq(attachments.id, attachment.id))
      .get();
    expect(movedRow?.project_id).toBe(projectId);
    expect(movedRow?.message_id).toBeTruthy();
    expect(movedRow?.path.startsWith(`uploads/${projectId}/`)).toBe(true);
    expect(fs.existsSync(draftDiskPath)).toBe(false);
    expect(fs.existsSync(path.join(dataDir, movedRow!.path))).toBe(true);

    const msgRow = db
      .select()
      .from(messages)
      .where(eq(messages.id, movedRow!.message_id!))
      .get();
    expect(msgRow?.project_id).toBe(projectId);

    // Hapus proyek membersihkan berkas dan baris lampiran
    const delProjRes = await projectDelete(
      makeJsonRequest(`http://127.0.0.1:3000/api/projects/${projectId}`, {
        method: "DELETE",
        cookie: sessionCookie,
      }),
      paramsFor(projectId)
    );
    expect(delProjRes.status).toBe(204);
    expect(fs.existsSync(path.join(dataDir, "uploads", projectId))).toBe(false);
    expect(
      db.select().from(attachments).where(eq(attachments.id, attachment.id)).all()
    ).toHaveLength(0);
  });

  it("menolak unggahan gambar bila model aktif teks saja", async () => {
    const png = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 0, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();

    const file = new File([new Uint8Array(png)], "kecil.png", { type: "image/png" });
    const res = await attachmentUploadPost(
      makeUploadRequest(file, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(res.status).toBe(422);
    const json = (await res.json()) as { error: { code: string; message: string } };
    expect(json.error.code).toBe("MODEL_UNSUPPORTED_INPUT");
    expect(json.error.message).toContain("Model ini hanya mendukung teks");
  });

  it("mengekstrak teks PDF dan menolak PDF tanpa teks dengan saran yang diminta", async () => {
    const validPdf = buildTextPdf("Halo Rencanaku PDF");
    const validFile = new File([new Uint8Array(validPdf)], "spesifikasi.pdf", {
      type: "application/pdf",
    });

    const okRes = await attachmentUploadPost(
      makeUploadRequest(validFile, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(okRes.status).toBe(201);
    const { attachment } = (await okRes.json()) as {
      attachment: AttachmentSummary;
    };
    expect(attachment.kind).toBe("document");
    expect(attachment.mime).toBe("application/pdf");
    expect(attachment.token_estimate).toBeGreaterThan(0);

    const row = getDb()
      .select()
      .from(attachments)
      .where(eq(attachments.id, attachment.id))
      .get();
    expect(row?.extracted_text).toContain("Halo Rencanaku PDF");

    const emptyPdf = buildEmptyPdf();
    const emptyFile = new File([new Uint8Array(emptyPdf)], "scan.pdf", {
      type: "application/pdf",
    });
    const rejectRes = await attachmentUploadPost(
      makeUploadRequest(emptyFile, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(rejectRes.status).toBe(422);
    const rejectJson = (await rejectRes.json()) as {
      error: { code: string; message: string };
    };
    expect(rejectJson.error.message).toContain("Unggah halaman sebagai gambar");
  });

  it("mengonversi HTML ke markdown tanpa skrip/gaya dan mengirim header unduhan aman", async () => {
    const htmlContent =
      "<html><head><style>body{color:red}</style><script>alert(1)</script></head><body><h1>Catatan</h1><p>Isi dokumen</p></body></html>";
    const file = new File([htmlContent], "halaman.html", { type: "text/html" });

    const res = await attachmentUploadPost(
      makeUploadRequest(file, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(res.status).toBe(201);
    const { attachment } = (await res.json()) as {
      attachment: AttachmentSummary;
    };

    const row = getDb()
      .select()
      .from(attachments)
      .where(eq(attachments.id, attachment.id))
      .get();
    expect(row?.extracted_text).toContain("# Catatan");
    expect(row?.extracted_text).toContain("Isi dokumen");
    expect(row?.extracted_text).not.toContain("alert(1)");
    expect(row?.extracted_text).not.toContain("color:red");

    const getRes = await attachmentGet(
      makeJsonRequest(`http://127.0.0.1:3000/api/attachments/${attachment.id}`, {
        cookie: sessionCookie,
      }),
      paramsFor(attachment.id)
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(getRes.headers.get("content-disposition")).toContain("attachment;");
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("memotong dokumen > 200.000 karakter, menolak non-UTF-8, dan menolak tipe 415", async () => {
    const bigText = "Kata ".repeat(50_000); // > 200.000 char
    const bigFile = new File([bigText], "besar.md", { type: "text/markdown" });
    const bigRes = await attachmentUploadPost(
      makeUploadRequest(bigFile, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(bigRes.status).toBe(201);
    const { attachment: bigAtt } = (await bigRes.json()) as {
      attachment: AttachmentSummary;
    };
    expect(bigAtt.truncated).toBe(true);
    const bigRow = getDb()
      .select()
      .from(attachments)
      .where(eq(attachments.id, bigAtt.id))
      .get();
    expect(bigRow?.truncated).toBe(1);
    expect(bigRow?.extracted_text?.length).toBe(ATTACHMENT_LIMITS.maxExtractedChars);

    // Non-UTF-8
    const latin1Bytes = new Uint8Array([0xff, 0xfe, 0x80, 0x81]);
    const badUtf8File = new File([latin1Bytes], "rusak.txt", { type: "text/plain" });
    const badUtf8Res = await attachmentUploadPost(
      makeUploadRequest(badUtf8File, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(badUtf8Res.status).toBe(422);
    const badUtf8Json = (await badUtf8Res.json()) as {
      error: { message: string };
    };
    expect(badUtf8Json.error.message.toLowerCase()).toContain("utf-8");

    // Tipe tidak dikenal -> 415
    const exeFile = new File(["MZ"], "program.exe", { type: "application/octet-stream" });
    const exeRes = await attachmentUploadPost(
      makeUploadRequest(exeFile, { cookie: sessionCookie, modelId: "vision-model" })
    );
    expect(exeRes.status).toBe(415);
    const exeJson = (await exeRes.json()) as { error: { code: string } };
    expect(exeJson.error.code).toBe("UNSUPPORTED_MEDIA");

    // Ekstensi .png tetapi isi HTML -> 415
    const spoofed = new File(["<script>alert(1)</script>"], "palsu.png", {
      type: "image/png",
    });
    const spoofRes = await attachmentUploadPost(
      makeUploadRequest(spoofed, { cookie: sessionCookie, modelId: "vision-model" })
    );
    expect(spoofRes.status).toBe(415);

    // Hapus lampiran menghapus baris DB dan berkas disk
    const delRes = await attachmentDelete(
      makeJsonRequest(`http://127.0.0.1:3000/api/attachments/${bigAtt.id}`, {
        method: "DELETE",
        cookie: sessionCookie,
      }),
      paramsFor(bigAtt.id)
    );
    expect(delRes.status).toBe(204);
    expect(fs.existsSync(path.join(dataDir, bigRow!.path))).toBe(false);
    const delAgain = await attachmentDelete(
      makeJsonRequest(`http://127.0.0.1:3000/api/attachments/${bigAtt.id}`, {
        method: "DELETE",
        cookie: sessionCookie,
      }),
      paramsFor(bigAtt.id)
    );
    expect(delAgain.status).toBe(404);
  });

  it("menegakkan batas ukuran 20 MB gambar dan 25 MB dokumen serta proyek hanya dengan lampiran", async () => {
    const oversizedImg = Buffer.alloc(ATTACHMENT_LIMITS.maxImageBytes + 1, 0x01);
    const oversizedImgFile = new File([new Uint8Array(oversizedImg)], "terlalu-besar.png", {
      type: "image/png",
    });
    const imgRes = await attachmentUploadPost(
      makeUploadRequest(oversizedImgFile, {
        cookie: sessionCookie,
        modelId: "vision-model",
      })
    );
    expect(imgRes.status).toBe(422);

    const oversizedDoc = Buffer.alloc(ATTACHMENT_LIMITS.maxDocumentBytes + 1, 0x61);
    const oversizedDocFile = new File([new Uint8Array(oversizedDoc)], "terlalu-besar.txt", {
      type: "text/plain",
    });
    const docRes = await attachmentUploadPost(
      makeUploadRequest(oversizedDocFile, {
        cookie: sessionCookie,
        modelId: "text-model",
      })
    );
    expect(docRes.status).toBe(422);

    // Proyek baru dengan lampiran saja (teks kosong)
    const noteFile = new File(["Catatan ide aplikasi"], "ide-aplikasi.md", {
      type: "text/markdown",
    });
    const noteRes = await attachmentUploadPost(
      makeUploadRequest(noteFile, { cookie: sessionCookie, modelId: "text-model" })
    );
    expect(noteRes.status).toBe(201);
    const { attachment: noteAtt } = (await noteRes.json()) as {
      attachment: AttachmentSummary;
    };

    const projectRes = await projectCreatePost(
      makeJsonRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "",
          attachmentIds: [noteAtt.id],
          modelId: "text-model",
        },
      })
    );
    expect(projectRes.status).toBe(201);
    const created = (await projectRes.json()) as {
      projectId: string;
      project: { title: string };
    };
    expect(created.project.title).toBe("ide-aplikasi.md");
  });

  it("menerima 12 frame rekaman layar sebagai satu grup lampiran gambar bertanda waktu", async () => {
    const frameGroup = "video-group-12";
    const jpegBuffer = await sharp({
      create: {
        width: 1280,
        height: 720,
        channels: 3,
        background: { r: 24, g: 24, b: 24 },
      },
    })
      .jpeg({ quality: 80 })
      .toBuffer();

    const uploadedIds: string[] = [];
    for (let i = 1; i <= 12; i += 1) {
      const secs = (i - 1) * 10 + 5;
      const mm = String(Math.floor(secs / 60)).padStart(2, "0");
      const ss = String(secs % 60).padStart(2, "0");
      const label = `frame ${i}/12 (${mm}:${ss})`;
      const frameFile = new File(
        [new Uint8Array(jpegBuffer)],
        `demo-frame-${String(i).padStart(2, "0")}.jpg`,
        { type: "image/jpeg" }
      );

      const res = await attachmentUploadPost(
        makeUploadRequest(frameFile, {
          cookie: sessionCookie,
          modelId: "vision-model",
          frameGroup,
          frameLabel: label,
        })
      );
      expect(res.status).toBe(201);
      const { attachment } = (await res.json()) as {
        attachment: AttachmentSummary;
      };
      expect(attachment.kind).toBe("frame");
      expect(attachment.frame_group).toBe(frameGroup);
      expect(attachment.frame_label).toBe(label);
      expect(attachment.mime).toBe("image/webp");
      expect(attachment.thumb_url).toBe(`/api/attachments/${attachment.id}?thumb=1`);
      uploadedIds.push(attachment.id);
    }

    // Tolak pengiriman grup frame ke model teks saja
    const blockedRes = await projectCreatePost(
      makeJsonRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Analisis rekaman ini",
          attachmentIds: uploadedIds,
          modelId: "text-model",
        },
      })
    );
    expect(blockedRes.status).toBe(422);

    // Terima seluruh 12 frame pada model vision sebagai satu grup logis
    const projectRes = await projectCreatePost(
      makeJsonRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Analisis rekaman ini",
          attachmentIds: uploadedIds,
          modelId: "vision-model",
        },
      })
    );
    expect(projectRes.status).toBe(201);
    const { projectId } = (await projectRes.json()) as { projectId: string };

    const storedRows = getDb()
      .select()
      .from(attachments)
      .where(eq(attachments.project_id, projectId))
      .all();
    expect(storedRows).toHaveLength(12);
    expect(storedRows.every((row) => row.kind === "frame")).toBe(true);
    expect(storedRows.every((row) => row.frame_group === frameGroup)).toBe(true);
    expect(
      storedRows.some((row) => row.frame_label === "frame 1/12 (00:05)")
    ).toBe(true);
    expect(
      storedRows.some((row) => row.frame_label === "frame 12/12 (01:55)")
    ).toBe(true);
  });

  it("menolak grup frame lebih dari 24 item saat membuat proyek", async () => {
    const frameGroup = "video-group-over";
    const jpegBuffer = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 3,
        background: { r: 10, g: 10, b: 10 },
      },
    })
      .jpeg({ quality: 80 })
      .toBuffer();

    const uploadedIds: string[] = [];
    for (let i = 1; i <= 25; i += 1) {
      const frameFile = new File(
        [new Uint8Array(jpegBuffer)],
        `over-frame-${String(i).padStart(2, "0")}.jpg`,
        { type: "image/jpeg" }
      );
      const res = await attachmentUploadPost(
        makeUploadRequest(frameFile, {
          cookie: sessionCookie,
          modelId: "vision-model",
          frameGroup,
          frameLabel: `frame ${i}/25 (00:01)`,
        })
      );
      expect(res.status).toBe(201);
      const { attachment } = (await res.json()) as {
        attachment: AttachmentSummary;
      };
      uploadedIds.push(attachment.id);
    }

    const res = await projectCreatePost(
      makeJsonRequest("http://127.0.0.1:3000/api/projects", {
        method: "POST",
        cookie: sessionCookie,
        body: {
          text: "Terlalu banyak frame",
          attachmentIds: uploadedIds,
          modelId: "vision-model",
        },
      })
    );
    expect(res.status).toBe(422);
  });
});
