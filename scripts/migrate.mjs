import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_MIGRATIONS_DIR = path.join(PROJECT_ROOT, "drizzle");

function readTargetSchemaVersion(migrationsFolder) {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  if (!fs.existsSync(journalPath)) {
    throw new Error(`Berkas jurnal migrasi tidak ditemukan: ${journalPath}`);
  }
  const raw = fs.readFileSync(journalPath, "utf8");
  const journal = JSON.parse(raw);
  if (!Array.isArray(journal.entries)) {
    throw new Error("Format jurnal migrasi tidak valid.");
  }
  return journal.entries.length;
}

export function runMigrations(options = {}) {
  const dataDir = path.resolve(
    options.dataDir ?? process.env.DATA_DIR ?? path.join(PROJECT_ROOT, "data")
  );
  const dbPath = options.dbPath ?? path.join(dataDir, "rencanaku.db");
  const migrationsFolder = options.migrationsFolder ?? DEFAULT_MIGRATIONS_DIR;

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const targetVersion = readTargetSchemaVersion(migrationsFolder);
  const sqlite = new Database(dbPath);

  try {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("foreign_keys = ON");

    const db = drizzle(sqlite);
    migrate(db, { migrationsFolder });

    const currentVersion = Number(sqlite.pragma("user_version", { simple: true }));
    if (Number.isInteger(targetVersion) && targetVersion > currentVersion) {
      sqlite.pragma(`user_version = ${targetVersion}`);
    }

    const finalVersion = Number(sqlite.pragma("user_version", { simple: true }));
    return {
      dbPath,
      userVersion: finalVersion,
      migrationsFolder,
    };
  } finally {
    sqlite.close();
  }
}

const isMainModule =
  Boolean(process.argv[1]) &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  try {
    const result = runMigrations();
    process.stdout.write(
      `Migrasi selesai (${result.dbPath}), user_version=${result.userVersion}\n`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Gagal menjalankan migrasi: ${message}\n`);
    process.exit(1);
  }
}
