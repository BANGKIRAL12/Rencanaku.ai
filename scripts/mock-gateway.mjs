import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_FIXTURES_DIR = path.resolve(__dirname, "..", "tests", "fixtures");

function readJsonFixture(fixturesDir, filename) {
  const fullPath = path.join(fixturesDir, filename);
  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function detectScenario(req, body, defaultScenario) {
  const headerScenario = req.headers["x-mock-scenario"];
  if (typeof headerScenario === "string" && headerScenario.trim()) {
    return headerScenario.trim();
  }

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const systemText = messages
    .filter((m) => m?.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");

  const markerMatch = systemText.match(/\[SCENARIO:([a-z0-9_-]+)\]/i);
  if (markerMatch && markerMatch[1]) {
    return markerMatch[1].toLowerCase();
  }

  return defaultScenario;
}

function detectRole(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const systemText = messages
    .filter((m) => m?.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n")
    .toLowerCase();
  const userText = messages
    .filter((m) => m?.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n")
    .toLowerCase();

  const classifyRouterFromUserText = () => {
    const markerIndex = userText.lastIndexOf("pesan pengguna:");
    const targetText =
      markerIndex >= 0
        ? userText.slice(markerIndex + "pesan pengguna:".length).trim()
        : userText;

    if (
      targetText.includes("kenapa") ||
      targetText.includes("mengapa") ||
      targetText.includes("apakah") ||
      targetText.includes("bagaimana") ||
      targetText.includes("?")
    ) {
      return "router_discuss";
    }
    if (
      targetText.includes("ubah") ||
      targetText.includes("revisi") ||
      targetText.includes("ganti")
    ) {
      return "router_revise";
    }
    return "router";
  };

  if (systemText.includes("[fitur_final]")) {
    return "fitur_final";
  }
  if (systemText.includes("[stack_wizard]")) {
    return "stack_wizard";
  }
  if (systemText.includes("[stack_plan]")) {
    return "stack_plan";
  }
  if (systemText.includes("[stack_candidates]")) {
    return "stack_candidates";
  }

  const roleMatch = systemText.match(/\[ROLE:([a-z0-9_-]+)\]/i);
  if (roleMatch && roleMatch[1]) {
    const matchedRole = roleMatch[1].toLowerCase();
    if (matchedRole === "router") {
      return classifyRouterFromUserText();
    }
    return matchedRole;
  }

  if (systemText.includes("router")) {
    return classifyRouterFromUserText();
  }
  if (systemText.includes("wizard") || systemText.includes("pertanyaan stack")) {
    return "stack_wizard";
  }
  if (systemText.includes("perencana fitur") || systemText.includes("daftar fitur")) {
    return "fitur";
  }
  return "default";
}

function buildDynamicFiturBatch(body, fallbackFixture) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const userText = messages
    .filter((m) => m?.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");

  const catMatch = userText.match(/Kategori:\s*([^\n]+)/i);
  const countMatch = userText.match(/Jumlah:\s*(\d+)/i);
  const isRevise = /Instruksi revisi dari pengguna:/i.test(userText);

  if (!catMatch && !countMatch) {
    return fallbackFixture;
  }

  const category = (catMatch?.[1] || "Fitur Umum").trim();
  const requestedCount = Math.max(
    1,
    Math.min(25, Number.parseInt(countMatch?.[1] || "6", 10) || 6)
  );
  const suffixTag = isRevise ? " Revisi" : "";
  const efforts = ["R", "S", "T"];
  const slug = category
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .join(" ");

  const features = [];
  for (let i = 1; i <= requestedCount; i += 1) {
    const isUser = i <= 2;
    const isMvp = i <= Math.ceil(requestedCount * 0.6);
    const name = `${slug} Fitur ${i}${suffixTag}`.slice(0, 60);
    features.push({
      name,
      description: `Kemampuan ${name.toLowerCase()} pada kategori ${category} untuk alur aplikasi pengguna.`.slice(
        0,
        200
      ),
      category,
      tier: isMvp ? "MVP" : "Lanjutan",
      effort: efforts[(i - 1) % efforts.length],
      source: isUser ? "user" : "ai",
    });
  }

  return { features };
}

function buildDynamicFiturFinalRevision(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const userText = messages
    .filter((m) => m?.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");

  const existingByCode = new Map();
  const listMatch = userText.match(
    /Daftar fitur saat ini:\n([\s\S]*?)(?:\n\nFitur tambahan dicentang:|$)/i
  );
  if (listMatch && listMatch[1]) {
    for (const line of listMatch[1].split("\n")) {
      const m = line.match(/^(F-\d+)\s+\[([^/]+)\/[^/]+\/[^\]]+\]\s+(.+?)\s+—\s+(.+)$/i);
      if (m) {
        const num = Number.parseInt(m[1].slice(2), 10);
        const canonical = `F-${String(num).padStart(3, "0")}`;
        existingByCode.set(canonical, {
          code: canonical,
          category: m[2].trim(),
          name: m[3].trim(),
          description: m[4].trim(),
        });
      }
    }
  }

  const extras = [];
  const extrasMatch = userText.match(
    /Fitur tambahan dicentang:\n([\s\S]*?)(?:\n\nCatatan pengguna:|$)/i
  );
  if (extrasMatch && extrasMatch[1] && !extrasMatch[1].includes("(tidak ada)")) {
    for (const line of extrasMatch[1].split("\n")) {
      const cleaned = line.replace(/^-\s*/, "").trim();
      if (cleaned) {
        extras.push(cleaned);
      }
    }
  }

  const noteMatch = userText.match(
    /Catatan pengguna:\n([\s\S]*?)(?:\n\nTerapkan catatan pengguna|$)/i
  );
  const rawNote = noteMatch && noteMatch[1] ? noteMatch[1].trim() : "";
  const note = rawNote === "(tidak ada catatan)" ? "" : rawNote;

  const refCodes = [];
  const refRegex = /\bF-(\d+)\b/gi;
  let match;
  while ((match = refRegex.exec(note)) !== null) {
    const num = Number.parseInt(match[1], 10);
    if (Number.isSafeInteger(num) && num > 0) {
      const canonical = `F-${String(num).padStart(3, "0")}`;
      if (!refCodes.includes(canonical)) {
        refCodes.push(canonical);
      }
    }
  }

  const unknownCodes = refCodes.filter((code) => !existingByCode.has(code));
  if (unknownCodes.length > 0) {
    return {
      needsClarification: true,
      clarificationQuestion: `Saya tidak menemukan kode fitur ${unknownCodes.join(", ")} pada daftar fitur saat ini. Mohon konfirmasi kode fitur yang dimaksud.`,
      updates: [],
      additions: [],
    };
  }

  const updates = [];
  for (const code of refCodes) {
    const existing = existingByCode.get(code);
    if (!existing) continue;
    const renameMatch = note.match(
      new RegExp(`${code}[^\\n]*?(?:ubah\\s+nama\\s+(?:jadi|menjadi)|ganti\\s+(?:nama\\s+)?(?:jadi|menjadi))\\s+["']?([^"'.\\n]+)["']?`, "i")
    );
    const nextName = renameMatch && renameMatch[1]
      ? renameMatch[1].trim().slice(0, 60)
      : existing.name;
    const nextDescription = `Disesuaikan berdasarkan catatan: ${note}`.slice(0, 200);
    updates.push({
      code: existing.code,
      ...(nextName !== existing.name ? { name: nextName } : {}),
      description: nextDescription,
      reason: `Diterapkan dari catatan pengguna untuk ${existing.code}.`,
    });
  }

  const additions = extras.map((text) => ({
    name: text.slice(0, 60),
    description: `Fitur tambahan dari pengguna: ${text}`.slice(0, 200),
    category: "Fitur Tambahan",
    tier: "MVP",
    effort: "S",
    source: "user",
    reason: "Ditambahkan dari daftar fitur tambahan tercentang.",
  }));

  if (additions.length === 0 && /tambah(?:kan)?\s+fitur\s+/i.test(note)) {
    const addMatch = note.match(
      /tambah(?:kan)?\s+fitur\s+["']?([^"',.\n]+?)(?:\s+(?:dan|serta)\b|\s*["',.\n]|$)/i
    );
    if (addMatch && addMatch[1]) {
      const featureName = addMatch[1].trim().slice(0, 60);
      additions.push({
        name: featureName,
        description: `Fitur tambahan sesuai catatan pengguna: ${featureName}`.slice(0, 200),
        category: "Fitur Tambahan",
        tier: "MVP",
        effort: "S",
        source: "user",
        reason: "Ditambahkan dari catatan pengguna.",
      });
    }
  }

  return {
    needsClarification: false,
    updates,
    additions,
    summaryNote: "Catatan pengguna berhasil diterapkan ke daftar fitur.",
  };
}

function buildDynamicStackWizard(body, fallbackFixture) {
  const baseQuestions = Array.isArray(fallbackFixture?.questions)
    ? fallbackFixture.questions
    : [];
  if (baseQuestions.length === 0) {
    return fallbackFixture;
  }

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const userText = messages
    .filter((m) => m?.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");

  const instructionMatch = userText.match(
    /Arahan atau keputusan tambahan pengguna:\n([\s\S]*?)(?:\n\nBuat 4-8 pertanyaan|$)/i
  );
  const instructionText = (instructionMatch?.[1] || "").trim().toLowerCase();

  if (!instructionText) {
    return fallbackFixture;
  }

  const topicMatchers = [
    { id: "stack_utama", pattern: /\b(next\.?js|nuxt|remix|sveltekit|laravel|django)\b/i },
    { id: "frontend", pattern: /\b(tailwind|chakra|mui|shadcn|bootstrap)\b/i },
    { id: "database", pattern: /\b(sqlite|postgres(?:ql)?|mysql|mariadb|mongodb|supabase)\b/i },
    { id: "autentikasi", pattern: /\b(oauth|clerk|auth\.?js|nextauth|jwt|password bersama)\b/i },
    { id: "hosting", pattern: /\b(vps|vercel|cloudflare|fly\.?io|tailscale|lokal saja)\b/i },
    { id: "agent_coding", pattern: /\b(claude code|codex|cursor|gemini cli|copilot)\b/i },
  ];

  const skippedIds = new Set();
  for (const matcher of topicMatchers) {
    if (matcher.pattern.test(instructionText)) {
      skippedIds.add(matcher.id);
    }
  }

  const filtered = baseQuestions.filter((q) => !skippedIds.has(q.id));
  if (filtered.length >= 4) {
    return { questions: filtered.slice(0, 8) };
  }

  // Jaga batas minimum 4 pertanyaan sesuai skema PRD.
  return { questions: baseQuestions.slice(0, 4) };
}

function buildDynamicStackCandidates(body, fallbackFixture) {
  const baseItems = Array.isArray(fallbackFixture?.items)
    ? fallbackFixture.items.map((item) => ({ ...item }))
    : [];
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const userText = messages
    .filter((m) => m?.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .join("\n");
  const lower = userText.toLowerCase();

  const hasFeedback = lower.includes("masalah verifikasi registry yang wajib diperbaiki:");
  const hasChange = lower.includes("permintaan perubahan pengguna:");

  if (hasChange) {
    const changeMatch = userText.match(
      /Permintaan perubahan pengguna:\n([\s\S]*?)(?:\nPertahankan nama|\n\n|$)/i
    );
    const changeText = (changeMatch?.[1] || "").toLowerCase();
    if (changeText.includes("zod")) {
      baseItems.push({
        layer: "Validasi",
        name: "zod",
        ecosystem: "npm",
        purpose: "Validasi skema runtime",
        reason: "Ditambahkan sesuai permintaan perubahan pengguna.",
      });
    }
    if (changeText.includes("date-fns")) {
      baseItems.push({
        layer: "Utilitas",
        name: "date-fns",
        ecosystem: "npm",
        purpose: "Pemformatan tanggal",
        reason: "Ditambahkan sesuai permintaan perubahan pengguna.",
      });
    }
  }

  if (lower.includes("uji-paket-hilang") && !hasFeedback) {
    baseItems.push({
      layer: "Utilitas",
      name: "paket-hantu-xyz",
      ecosystem: "npm",
      purpose: "Pengujian paket tidak ada di registry",
      reason: "Kandidat awal untuk menguji penolakan registry.",
    });
  }

  if (lower.includes("uji-paket-deprecated") && !hasFeedback) {
    baseItems.push({
      layer: "Utilitas",
      name: "legacy-deprecated-pkg",
      ecosystem: "npm",
      purpose: "Pengujian paket deprecated",
      reason: "Kandidat awal untuk menguji penolakan paket deprecated.",
    });
  }

  if (hasFeedback) {
    const filtered = baseItems.filter(
      (item) =>
        item.name !== "paket-hantu-xyz" && item.name !== "legacy-deprecated-pkg"
    );
    if (lower.includes("paket-hantu-xyz") || lower.includes("legacy-deprecated-pkg")) {
      filtered.push({
        layer: "Utilitas",
        name: "zod",
        ecosystem: "npm",
        purpose: "Validasi skema dan data runtime",
        reason: "Pengganti aktif untuk paket yang ditolak registry.",
      });
    }
    return { items: filtered };
  }

  return { items: baseItems };
}

function sendJson(res, status, payload) {
  const serialized = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(serialized),
  });
  res.end(serialized);
}

function sendChatCompletionJson(res, { model, content, finishReason = "stop", usage }) {
  const payload = {
    id: `chatcmpl-mock-${Date.now()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: model || "mock-gpt-4.1",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content },
        finish_reason: finishReason,
      },
    ],
  };
  if (usage !== null) {
    payload.usage = usage ?? {
      prompt_tokens: 42,
      completion_tokens: Math.max(1, Math.ceil(content.length / 4)),
      total_tokens: 42 + Math.max(1, Math.ceil(content.length / 4)),
    };
  }
  sendJson(res, 200, payload);
}

function writeSseChunk(res, data) {
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function sendChatCompletionStream(
  req,
  res,
  { model, chunks, finishReason = "stop", intervalMs = 0, includeUsage = true, onAbort }
) {
  const completionId = `chatcmpl-mock-${Date.now()}`;
  const created = Math.floor(Date.now() / 1000);
  const resolvedModel = model || "mock-gpt-4.1";

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
  });

  let closed = false;
  let timer = null;

  const markClosed = () => {
    if (closed) {
      return;
    }
    closed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  req.on("aborted", () => {
    if (!closed) {
      onAbort?.();
    }
    markClosed();
  });

  res.on("close", () => {
    if (!res.writableEnded && !closed) {
      onAbort?.();
    }
    markClosed();
  });

  const emitChunk = (index) => {
    if (closed) {
      return;
    }

    if (index < chunks.length) {
      writeSseChunk(res, {
        id: completionId,
        object: "chat.completion.chunk",
        created,
        model: resolvedModel,
        choices: [
          {
            index: 0,
            delta: index === 0 ? { role: "assistant", content: chunks[index] } : { content: chunks[index] },
            finish_reason: null,
          },
        ],
      });

      if (intervalMs > 0) {
        timer = setTimeout(() => emitChunk(index + 1), intervalMs);
      } else {
        setImmediate(() => emitChunk(index + 1));
      }
      return;
    }

    writeSseChunk(res, {
      id: completionId,
      object: "chat.completion.chunk",
      created,
      model: resolvedModel,
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: finishReason,
        },
      ],
    });

    if (includeUsage) {
      const completionTokens = Math.max(
        1,
        Math.ceil(chunks.join("").length / 4)
      );
      writeSseChunk(res, {
        id: completionId,
        object: "chat.completion.chunk",
        created,
        model: resolvedModel,
        choices: [],
        usage: {
          prompt_tokens: 30,
          completion_tokens: completionTokens,
          total_tokens: 30 + completionTokens,
        },
      });
    }

    res.write("data: [DONE]\n\n");
    markClosed();
    res.end();
  };

  emitChunk(0);
}

export function createMockGatewayServer(options = {}) {
  const fixturesDir = options.fixturesDir || DEFAULT_FIXTURES_DIR;
  const modelsFixture = readJsonFixture(fixturesDir, "mock-gateway-models.json");
  const scenarios = readJsonFixture(fixturesDir, "mock-gateway-scenarios.json");

  let defaultScenario = options.scenario || process.env.MOCK_GATEWAY_SCENARIO || "normal";
  const stats = {
    requests: 0,
    activeRequests: 0,
    abortedRequests: 0,
    chatRequests: 0,
    invalidThenValidAttempt: 0,
    alwaysInvalidAttempt: 0,
    lastAuthHeader: null,
    lastRequestBody: null,
    requestLog: [],
  };

  const resetStats = () => {
    stats.requests = 0;
    stats.activeRequests = 0;
    stats.abortedRequests = 0;
    stats.chatRequests = 0;
    stats.invalidThenValidAttempt = 0;
    stats.alwaysInvalidAttempt = 0;
    stats.lastAuthHeader = null;
    stats.lastRequestBody = null;
    stats.requestLog = [];
  };

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || "/", "http://127.0.0.1");
    const pathname = parsedUrl.pathname;

    // Endpoint kontrol khusus tes (bukan bagian API OpenAI).
    if (pathname === "/__mock/stats" && req.method === "GET") {
      sendJson(res, 200, { ...stats, defaultScenario });
      return;
    }

    if (pathname === "/__mock/reset" && req.method === "POST") {
      const raw = await readRequestBody(req);
      resetStats();
      if (raw.length > 0) {
        try {
          const parsed = JSON.parse(raw.toString("utf8"));
          if (typeof parsed.scenario === "string" && parsed.scenario.trim()) {
            defaultScenario = parsed.scenario.trim();
          }
        } catch {
          // Abaikan body opsional yang tidak valid.
        }
      }
      sendJson(res, 200, { ok: true, defaultScenario });
      return;
    }

    stats.requests += 1;
    stats.activeRequests += 1;
    stats.lastAuthHeader = req.headers.authorization || null;

    let decremented = false;
    const doneActive = () => {
      if (!decremented) {
        decremented = true;
        stats.activeRequests = Math.max(0, stats.activeRequests - 1);
      }
    };
    res.on("finish", doneActive);
    res.on("close", doneActive);

    const recordAbort = () => {
      stats.abortedRequests += 1;
    };

    try {
      // Skenario 401 lewat header atau default.
      const headerScenario = req.headers["x-mock-scenario"];
      const preScenario =
        typeof headerScenario === "string" && headerScenario.trim()
          ? headerScenario.trim()
          : defaultScenario;

      if (preScenario === "error-401") {
        sendJson(res, 401, {
          error: {
            message: "API key tidak valid (mock 401).",
            type: "authentication_error",
          },
        });
        return;
      }

      if (pathname === "/v1/models" && req.method === "GET") {
        sendJson(res, 200, modelsFixture);
        return;
      }

      if (pathname === "/v1/audio/transcriptions" && req.method === "POST") {
        await readRequestBody(req);
        if (preScenario === "timeout") {
          const timer = setTimeout(() => {
            if (!res.writableEnded) {
              sendJson(res, 200, scenarios.transcription);
            }
          }, scenarios.timeout.delayMs);
          req.on("close", () => {
            clearTimeout(timer);
            if (!res.writableEnded) {
              recordAbort();
            }
          });
          return;
        }
        sendJson(res, 200, scenarios.transcription);
        return;
      }

      if (pathname === "/v1/chat/completions" && req.method === "POST") {
        stats.chatRequests += 1;
        const rawBody = await readRequestBody(req);
        let body = {};
        try {
          body = JSON.parse(rawBody.toString("utf8"));
        } catch {
          sendJson(res, 400, {
            error: { message: "Body JSON tidak valid.", type: "invalid_request_error" },
          });
          return;
        }
        stats.lastRequestBody = body;

        const scenario = detectScenario(req, body, defaultScenario);
        const role = detectRole(body);
        const isStream = body.stream === true;
        const includeUsage = body.stream_options?.include_usage !== false;

        stats.requestLog.push({
          scenario,
          role,
          stream: isStream,
          responseFormat: body.response_format?.type ?? null,
        });

        if (scenario === "error-401") {
          sendJson(res, 401, {
            error: {
              message: "API key tidak valid (mock 401).",
              type: "authentication_error",
            },
          });
          return;
        }

        if (scenario === "router-error" && role.startsWith("router")) {
          sendJson(res, 500, {
            error: {
              message: "Router tiruan gagal sementara (mock 500).",
              type: "server_error",
            },
          });
          return;
        }

        if (scenario === "timeout") {
          const delayMs = options.timeoutDelayMs ?? scenarios.timeout.delayMs;
          const timer = setTimeout(() => {
            if (!res.writableEnded) {
              sendChatCompletionJson(res, {
                model: body.model,
                content: scenarios.timeout.text,
              });
            }
          }, delayMs);
          const onClose = () => {
            clearTimeout(timer);
            if (!res.writableEnded) {
              recordAbort();
            }
          };
          req.on("aborted", onClose);
          res.on("close", onClose);
          return;
        }

        if (scenario === "slow-stream") {
          const slow = scenarios.slowStream;
          const intervalMs = options.slowStreamIntervalMs ?? slow.intervalMs;
          if (isStream) {
            sendChatCompletionStream(req, res, {
              model: body.model,
              chunks: slow.chunks,
              intervalMs,
              includeUsage,
              onAbort: recordAbort,
            });
          } else {
            const timer = setTimeout(() => {
              if (!res.writableEnded) {
                sendChatCompletionJson(res, {
                  model: body.model,
                  content: slow.chunks.join(""),
                });
              }
            }, intervalMs * slow.chunks.length);
            res.on("close", () => {
              clearTimeout(timer);
              if (!res.writableEnded) {
                recordAbort();
              }
            });
          }
          return;
        }

        if (scenario === "reject-structured-output") {
          if (body.response_format?.type === "json_schema") {
            sendJson(res, 400, {
              error: {
                message: "response_format type json_schema is not supported by this model.",
                type: "invalid_request_error",
              },
            });
            return;
          }
          const payload =
            role === "fitur"
              ? buildDynamicFiturBatch(body, scenarios.normal.roles.fitur)
              : role === "fitur_final"
                ? buildDynamicFiturFinalRevision(body)
                : role === "stack_wizard"
                  ? buildDynamicStackWizard(body, scenarios.normal.roles.stack_wizard)
                  : role === "stack_candidates"
                    ? buildDynamicStackCandidates(body, scenarios.normal.roles.stack_candidates)
                    : (scenarios.normal.roles[role] ?? scenarios.normal.roles.router);
          sendChatCompletionJson(res, {
            model: body.model,
            content: JSON.stringify(payload),
          });
          return;
        }

        if (scenario === "invalid-then-valid") {
          stats.invalidThenValidAttempt += 1;
          const isFirst = stats.invalidThenValidAttempt === 1;
          const content = isFirst
            ? scenarios.invalidThenValid.invalidFenced
            : JSON.stringify(scenarios.invalidThenValid.valid);
          sendChatCompletionJson(res, {
            model: body.model,
            content,
          });
          return;
        }

        if (scenario === "always-invalid") {
          const list = scenarios.alwaysInvalid.responses;
          const idx = Math.min(stats.alwaysInvalidAttempt, list.length - 1);
          stats.alwaysInvalidAttempt += 1;
          sendChatCompletionJson(res, {
            model: body.model,
            content: list[idx],
          });
          return;
        }

        if (scenario === "truncated") {
          const text = scenarios.truncated.text;
          if (isStream) {
            const mid = Math.ceil(text.length / 2);
            sendChatCompletionStream(req, res, {
              model: body.model,
              chunks: [text.slice(0, mid), text.slice(mid)],
              finishReason: "length",
              includeUsage,
              onAbort: recordAbort,
            });
          } else {
            sendChatCompletionJson(res, {
              model: body.model,
              content: text,
              finishReason: "length",
            });
          }
          return;
        }

        if (scenario === "no-usage") {
          const text = scenarios.normal.defaultText;
          if (isStream) {
            sendChatCompletionStream(req, res, {
              model: body.model,
              chunks: [text],
              includeUsage: false,
              onAbort: recordAbort,
            });
          } else {
            sendChatCompletionJson(res, {
              model: body.model,
              content: text,
              usage: null,
            });
          }
          return;
        }

        // Skenario default: normal
        const structuredPayload =
          role === "fitur"
            ? buildDynamicFiturBatch(body, scenarios.normal.roles.fitur)
            : role === "fitur_final"
              ? buildDynamicFiturFinalRevision(body)
              : role === "stack_wizard"
                ? buildDynamicStackWizard(body, scenarios.normal.roles.stack_wizard)
                : role === "stack_candidates"
                  ? buildDynamicStackCandidates(body, scenarios.normal.roles.stack_candidates)
                  : scenarios.normal.roles[role];
        const isTextRolePayload = typeof structuredPayload === "string";
        const wantsJson =
          !isTextRolePayload &&
          (body.response_format?.type === "json_schema" ||
            body.response_format?.type === "json_object" ||
            structuredPayload !== undefined);
        const content = isTextRolePayload
          ? structuredPayload
          : wantsJson
            ? JSON.stringify(structuredPayload ?? scenarios.normal.roles.router)
            : scenarios.normal.defaultText;

        if (isStream) {
          const midpoint = Math.max(1, Math.ceil(content.length / 2));
          sendChatCompletionStream(req, res, {
            model: body.model,
            chunks: [content.slice(0, midpoint), content.slice(midpoint)],
            finishReason: "stop",
            includeUsage,
            onAbort: recordAbort,
          });
          return;
        }

        sendChatCompletionJson(res, {
          model: body.model,
          content,
          finishReason: "stop",
        });
        return;
      }

      sendJson(res, 404, {
        error: { message: `Endpoint tidak ditemukan: ${pathname}` },
      });
    } catch (error) {
      if (!res.writableEnded) {
        sendJson(res, 500, {
          error: {
            message:
              error instanceof Error ? error.message : "Mock gateway internal error",
          },
        });
      }
    }
  });

  return {
    server,
    getStats: () => ({ ...stats, defaultScenario }),
    resetStats,
    setScenario(next) {
      defaultScenario = next;
    },
    listen(port = 0, host = "127.0.0.1") {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => {
          const addr = server.address();
          const actualPort =
            addr && typeof addr === "object" ? addr.port : port;
          resolve({
            host,
            port: actualPort,
            baseUrl: `http://${host}:${actualPort}/v1`,
          });
        });
      });
    },
    close() {
      return new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

function parseCliArgs(argv) {
  const args = {
    host: process.env.MOCK_GATEWAY_HOST || "127.0.0.1",
    port: Number(process.env.MOCK_GATEWAY_PORT || 4010),
    scenario: process.env.MOCK_GATEWAY_SCENARIO || "normal",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--port" && argv[i + 1]) {
      args.port = Number(argv[i + 1]);
      i += 1;
    } else if (token === "--host" && argv[i + 1]) {
      args.host = argv[i + 1];
      i += 1;
    } else if (token === "--scenario" && argv[i + 1]) {
      args.scenario = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  const instance = createMockGatewayServer({ scenario: args.scenario });
  instance
    .listen(args.port, args.host)
    .then((info) => {
      process.stdout.write(
        `${JSON.stringify({
          level: "info",
          time: new Date().toISOString(),
          msg: "Mock gateway aktif",
          baseUrl: info.baseUrl,
          scenario: args.scenario,
        })}\n`
      );
    })
    .catch((error) => {
      process.stderr.write(`Gagal menjalankan mock gateway: ${error.message}\n`);
      process.exit(1);
    });

  const shutdown = () => {
    instance.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
