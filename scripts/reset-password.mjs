import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { hash as argon2Hash } from "@node-rs/argon2";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "..");
const DB_FILENAME = "rencanaku.db";
const PASSWORD_MIN_LENGTH = 10;
const MAX_ATTEMPTS = 3;

const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id
  version: 1, // v0x13
  memoryCost: 19456, // 19 MiB (KiB)
  timeCost: 2,
  parallelism: 1,
};

export function resolveDbPath(dataDirOverride) {
  const dataDir = path.resolve(
    dataDirOverride ?? process.env.DATA_DIR ?? path.join(PROJECT_ROOT, "data")
  );
  return path.join(dataDir, DB_FILENAME);
}

export function validateNewPassword(password, confirm) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return {
      ok: false,
      message: `Password minimal ${PASSWORD_MIN_LENGTH} karakter.`,
    };
  }
  if (password !== confirm) {
    return {
      ok: false,
      message: "Konfirmasi password tidak sama.",
    };
  }
  return { ok: true };
}

function readHiddenLineTty(promptText) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let buffer = "";

    stdout.write(promptText);
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    const cleanup = () => {
      stdin.removeListener("data", onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("Dibatalkan oleh pengguna."));
          return;
        }
        if (ch === "\r" || ch === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(buffer);
          return;
        }
        if (ch === "\u007f" || ch === "\b") {
          if (buffer.length > 0) {
            buffer = buffer.slice(0, -1);
          }
          continue;
        }
        if (ch >= " " || ch === "\t") {
          buffer += ch;
        }
      }
    };

    stdin.on("data", onData);
  });
}

function createPipedLineReader() {
  const rl = readline.createInterface({
    input: process.stdin,
    terminal: false,
  });
  const lines = [];
  const waiters = [];
  let closed = false;

  rl.on("line", (line) => {
    if (waiters.length > 0) {
      const resolve = waiters.shift();
      resolve(line);
    } else {
      lines.push(line);
    }
  });

  rl.on("close", () => {
    closed = true;
    while (waiters.length > 0) {
      const resolve = waiters.shift();
      resolve(null);
    }
  });

  return {
    async nextLine(promptText) {
      process.stdout.write(promptText);
      if (lines.length > 0) {
        return lines.shift();
      }
      if (closed) {
        return null;
      }
      return new Promise((resolve) => {
        waiters.push(resolve);
      });
    },
    close() {
      rl.close();
    },
  };
}

export async function resetPasswordInDatabase(dbPath, newPassword) {
  if (!fs.existsSync(dbPath)) {
    throw new Error("Belum ada data, jalankan aplikasi dulu");
  }

  const sqlite = new Database(dbPath);
  try {
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("foreign_keys = ON");

    const hasAuthTable = sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'auth'"
      )
      .get();

    if (!hasAuthTable) {
      throw new Error("Belum ada data, jalankan aplikasi dulu");
    }

    const passwordHash = await argon2Hash(newPassword, ARGON2_OPTIONS);
    const nowIso = new Date().toISOString();

    const result = sqlite.transaction(() => {
      const existing = sqlite
        .prepare("SELECT id, session_epoch FROM auth WHERE id = 1")
        .get();

      let nextEpoch = 1;
      if (existing) {
        nextEpoch = Number(existing.session_epoch) + 1;
        sqlite
          .prepare(
            "UPDATE auth SET password_hash = ?, session_epoch = ?, updated_at = ? WHERE id = 1"
          )
          .run(passwordHash, nextEpoch, nowIso);
      } else {
        sqlite
          .prepare(
            "INSERT INTO auth (id, password_hash, session_epoch, created_at, updated_at) VALUES (1, ?, 1, ?, ?)"
          )
          .run(passwordHash, nowIso, nowIso);
      }

      const hasAttemptsTable = sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'login_attempts'"
        )
        .get();
      if (hasAttemptsTable) {
        sqlite.prepare("DELETE FROM login_attempts").run();
      }

      return { sessionEpoch: nextEpoch };
    })();

    return result;
  } finally {
    sqlite.close();
  }
}

async function main() {
  const dbPath = resolveDbPath();
  if (!fs.existsSync(dbPath)) {
    process.stderr.write("Belum ada data, jalankan aplikasi dulu\n");
    process.exit(1);
  }

  // Pastikan tabel auth sudah ada sebelum meminta input.
  const probe = new Database(dbPath, { readonly: true });
  try {
    const hasAuthTable = probe
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'auth'"
      )
      .get();
    if (!hasAuthTable) {
      process.stderr.write("Belum ada data, jalankan aplikasi dulu\n");
      process.exit(1);
    }
  } finally {
    probe.close();
  }

  const isTty = Boolean(process.stdin.isTTY);
  const piped = isTty ? null : createPipedLineReader();

  try {
    let validPassword = null;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const readLine = isTty
        ? readHiddenLineTty
        : (promptText) => piped.nextLine(promptText);

      const password = await readLine("Password baru (minimal 10 karakter): ");
      if (password === null) {
        process.stderr.write("Input berakhir sebelum password diisi.\n");
        process.exit(1);
      }

      const confirm = await readLine("Ulangi password baru: ");
      if (confirm === null) {
        process.stderr.write("Input berakhir sebelum konfirmasi diisi.\n");
        process.exit(1);
      }

      const check = validateNewPassword(password, confirm);
      if (check.ok) {
        validPassword = password;
        break;
      }

      const remaining = MAX_ATTEMPTS - attempt;
      if (remaining > 0) {
        process.stderr.write(
          `${check.message} Sisa percobaan: ${remaining}.\n`
        );
      } else {
        process.stderr.write(
          `${check.message} Batas maksimal ${MAX_ATTEMPTS} percobaan tercapai.\n`
        );
      }
    }

    if (!validPassword) {
      process.exit(1);
    }

    const result = await resetPasswordInDatabase(dbPath, validPassword);
    process.stdout.write(
      `Password berhasil direset. Semua sesi lama dinonaktifkan (epoch=${result.sessionEpoch}).\n`
    );
  } finally {
    piped?.close();
  }
}

const isMainModule =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });
}
