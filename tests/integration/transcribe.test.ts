import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as setupPost } from "@/app/api/auth/setup/route";
import { PUT as settingsPut } from "@/app/api/settings/route";
import { POST as transcribePost } from "@/app/api/transcribe/route";
import { SESSION_COOKIE_NAME } from "@/server/auth/session";
import { closeDb } from "@/server/db/client";
import { VOICE_LIMITS } from "@/types/voice";

const PROJECT_ROOT = process.cwd();
const MIGRATE_SCRIPT = path.join(PROJECT_ROOT, "scripts", "migrate.mjs");
const SECRET_API_KEY = "sk-transcribe-secret-key-4321";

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
  const method = options.method ?? "POST";
  const headers = new Headers();
  headers.set("host", parsed.host);
  headers.set("origin", options.origin ?? parsed.origin);
  headers.set("content-type", "application/json");
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  return new Request(url, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function makeTranscribeRequest(
  audioFile: File | null,
  options: {
    cookie?: string;
    origin?: string;
    contentLengthOverride?: number;
  } = {}
): Request {
  const url = "http://127.0.0.1:3000/api/transcribe";
  const parsed = new URL(url);
  const formData = new FormData();
  if (audioFile) {
    formData.append("audio", audioFile);
  }

  const headers = new Headers();
  headers.set("host", parsed.host);
  headers.set("origin", options.origin ?? parsed.origin);
  if (options.cookie) {
    headers.set("cookie", options.cookie);
  }
  if (typeof options.contentLengthOverride === "number") {
    headers.set("content-length", String(options.contentLengthOverride));
  }

  return new Request(url, {
    method: "POST",
    headers,
    body: formData,
  });
}

async function startMockServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe("integrasi POST /api/transcribe", () => {
  let dataDir = "";
  let sessionCookie = "";
  const serversToClose: Array<() => Promise<void>> = [];
  const originalDataDir = process.env.DATA_DIR;
  const originalSecret = process.env.APP_SECRET;
  const originalHost = process.env.APP_HOST;

  beforeEach(async () => {
    closeDb();
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-transcribe-int-"));
    process.env.DATA_DIR = dataDir;
    process.env.APP_SECRET = "transcribe-integration-secret-at-least-32-chars";
    process.env.APP_HOST = "127.0.0.1";

    execFileSync(process.execPath, [MIGRATE_SCRIPT], {
      env: { ...process.env, DATA_DIR: dataDir },
      stdio: "pipe",
    });

    const setupRes = await setupPost(
      makeJsonRequest("http://127.0.0.1:3000/api/auth/setup", {
        body: {
          password: "password-transcribe-123",
          confirm: "password-transcribe-123",
        },
      })
    );
    expect(setupRes.status).toBe(201);
    sessionCookie = extractSessionCookie(setupRes);
  });

  afterEach(async () => {
    while (serversToClose.length > 0) {
      const close = serversToClose.pop();
      if (close) {
        await close();
      }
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

  it("mewajibkan sesi dan memeriksa Origin", async () => {
    const audio = new File([new Uint8Array([1, 2, 3])], "rekaman.webm", {
      type: "audio/webm",
    });
    expect((await transcribePost(makeTranscribeRequest(audio))).status).toBe(401);
    expect(
      (
        await transcribePost(
          makeTranscribeRequest(audio, {
            cookie: sessionCookie,
            origin: "https://evil.example",
          })
        )
      ).status
    ).toBe(403);
  });

  it("menolak field audio hilang, kosong, format tak didukung, dan ukuran > 25 MB", async () => {
    const missingRes = await transcribePost(
      makeTranscribeRequest(null, { cookie: sessionCookie })
    );
    expect(missingRes.status).toBe(422);

    const emptyFile = new File([], "kosong.webm", { type: "audio/webm" });
    const emptyRes = await transcribePost(
      makeTranscribeRequest(emptyFile, { cookie: sessionCookie })
    );
    expect(emptyRes.status).toBe(422);

    const oversizedHeaderRes = await transcribePost(
      makeTranscribeRequest(
        new File([new Uint8Array([1, 2, 3])], "kecil.webm", { type: "audio/webm" }),
        {
          cookie: sessionCookie,
          contentLengthOverride:
            VOICE_LIMITS.maxAudioBytes + VOICE_LIMITS.maxMultipartOverheadBytes + 1,
        }
      )
    );
    expect(oversizedHeaderRes.status).toBe(422);

    // Uji file nyata > 25 MB tanpa content-length override
    const tooLargeBytes = Buffer.alloc(VOICE_LIMITS.maxAudioBytes + 1, 0x01);
    const tooLargeFile = new File([new Uint8Array(tooLargeBytes)], "besar.webm", {
      type: "audio/webm",
    });
    const tooLargeRes = await transcribePost(
      makeTranscribeRequest(tooLargeFile, { cookie: sessionCookie })
    );
    expect(tooLargeRes.status).toBe(422);
    expect((await tooLargeRes.json()).error.message).toContain("25 MB");

    // Configure gateway + transcription model to verify 415 check
    await settingsPut(
      makeJsonRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          gateway: { name: "Mock", baseUrl: "http://127.0.0.1:9999/v1" },
          general: { transcriptionModel: "whisper-1" },
        },
      })
    );

    const wrongTypeFile = new File(["<html>bad</html>"], "halaman.html", {
      type: "text/html",
    });
    const wrongTypeRes = await transcribePost(
      makeTranscribeRequest(wrongTypeFile, { cookie: sessionCookie })
    );
    expect(wrongTypeRes.status).toBe(415);
  });

  it("meneruskan multipart ke /audio/transcriptions, tidak menyimpan rekaman di server, dan menangani 404/501/error", async () => {
    let mode: "ok" | "404" | "501" | "401" | "plain" | "bad-json" | "missing-text" =
      "ok";
    let capturedAuth: string | undefined;
    let capturedPath = "";
    let capturedBody = "";

    const mock = await startMockServer((req, res) => {
      capturedAuth = req.headers.authorization;
      capturedPath = req.url ?? "";
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        capturedBody = Buffer.concat(chunks).toString("utf8");

        if (mode === "404") {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: "Not Found" } }));
          return;
        }
        if (mode === "501") {
          res.writeHead(501, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { message: "Not Implemented" } }));
          return;
        }
        if (mode === "401") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              error: { message: `Invalid key ${SECRET_API_KEY}` },
            })
          );
          return;
        }
        if (mode === "plain") {
          res.writeHead(200, { "content-type": "text/plain" });
          res.end("Halo dari teks biasa");
          return;
        }
        if (mode === "bad-json") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end("bukan-json");
          return;
        }
        if (mode === "missing-text") {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ result: "salah field" }));
          return;
        }

        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ text: "Buat aplikasi manajemen inventaris" }));
      });
    });
    serversToClose.push(mock.close);

    // Belum diatur gateway -> 422
    const sampleAudio = new File(
      [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])],
      "suara.webm",
      { type: "audio/webm;codecs=opus" }
    );
    const noGatewayRes = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(noGatewayRes.status).toBe(422);

    // Simpan gateway tanpa model transkripsi -> 422
    await settingsPut(
      makeJsonRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          gateway: { name: "Mock", baseUrl: `${mock.baseUrl}/v1` },
          apiKey: SECRET_API_KEY,
          general: { speechLang: "id-ID", transcriptionModel: "" },
        },
      })
    );
    const noModelRes = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(noModelRes.status).toBe(422);

    // Atur model transkripsi -> sukses
    await settingsPut(
      makeJsonRequest("http://127.0.0.1:3000/api/settings", {
        method: "PUT",
        cookie: sessionCookie,
        body: {
          general: { speechLang: "id-ID", transcriptionModel: "whisper-1" },
        },
      })
    );

    const okRes = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      text: "Buat aplikasi manajemen inventaris",
    });
    expect(capturedPath).toBe("/v1/audio/transcriptions");
    expect(capturedAuth).toBe(`Bearer ${SECRET_API_KEY}`);
    expect(capturedBody).toContain('name="model"');
    expect(capturedBody).toContain("whisper-1");
    expect(capturedBody).toContain('name="language"');
    expect(capturedBody).toContain("id");
    expect(capturedBody).toContain('name="file"');

    // Pastikan rekaman tidak disimpan ke folder uploads
    const uploadsDir = path.join(dataDir, "uploads");
    if (fs.existsSync(uploadsDir)) {
      const files = fs.readdirSync(uploadsDir, { recursive: true });
      expect(files).toHaveLength(0);
    }

    // 404 -> 501 dengan pesan tepat
    mode = "404";
    const err404 = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(err404.status).toBe(501);
    expect((await err404.json()).error.message).toBe(
      "Gateway tidak mendukung transkripsi"
    );

    // 501 -> 501 dengan pesan tepat
    mode = "501";
    const err501 = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(err501.status).toBe(501);
    expect((await err501.json()).error.message).toBe(
      "Gateway tidak mendukung transkripsi"
    );

    // 401 -> 502 tanpa membocorkan API key
    mode = "401";
    const err401 = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(err401.status).toBe(502);
    const err401Text = await err401.text();
    expect(err401Text).not.toContain(SECRET_API_KEY);

    // Respons plain text
    mode = "plain";
    const plainRes = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(plainRes.status).toBe(200);
    expect(await plainRes.json()).toEqual({ text: "Halo dari teks biasa" });

    // Respons bukan JSON
    mode = "bad-json";
    const badJsonRes = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(badJsonRes.status).toBe(502);

    // JSON tanpa field text
    mode = "missing-text";
    const missingTextRes = await transcribePost(
      makeTranscribeRequest(sampleAudio, { cookie: sessionCookie })
    );
    expect(missingTextRes.status).toBe(502);
  });
});
