import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { logger } from "@/lib/logger";
import { SCHEMA_TABLES } from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof SCHEMA_TABLES>;

export interface DbConnection {
  db: AppDatabase;
  sqlite: Database.Database;
  dbPath: string;
}

const DB_FILENAME = "rencanaku.db";

const GLOBAL_DB_KEY = "__rencanaku_db_connection__";

type GlobalWithDb = typeof globalThis & {
  [GLOBAL_DB_KEY]?: DbConnection;
};

function isProjectRoot(dir: string): boolean {
  try {
    return (
      fs.existsSync(path.join(dir, "package.json")) &&
      fs.existsSync(path.join(dir, "drizzle"))
    );
  } catch {
    return false;
  }
}

function resolveProjectRoot(): string {
  const appDirEnv = process.env.APP_DIR?.trim();
  if (appDirEnv) {
    const resolvedAppDir = path.resolve(/*turbopackIgnore: true*/ appDirEnv);
    if (isProjectRoot(resolvedAppDir)) {
      return resolvedAppDir;
    }
  }

  const cwd = path.resolve(/*turbopackIgnore: true*/ process.cwd());
  if (isProjectRoot(cwd)) {
    return cwd;
  }

  const nestedApplet = path.join(cwd, "applet");
  if (isProjectRoot(nestedApplet)) {
    return nestedApplet;
  }

  return cwd;
}

function resolveDefaultDataDir(): string {
  return path.join(resolveProjectRoot(), "data");
}

export function resolveMigrationsDir(override?: string): string {
  const explicit = override?.trim();
  if (explicit) {
    return path.resolve(/*turbopackIgnore: true*/ explicit);
  }
  return path.join(resolveProjectRoot(), "drizzle");
}

export function resolveDataDir(override?: string): string {
  const explicit = override?.trim() || process.env.DATA_DIR?.trim();
  if (explicit) {
    return path.resolve(/*turbopackIgnore: true*/ explicit);
  }
  return resolveDefaultDataDir();
}

export function resolveDbPath(dataDirOverride?: string): string {
  return path.join(resolveDataDir(dataDirOverride), DB_FILENAME);
}

export function configureSqlitePragmas(sqlite: Database.Database): void {
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("foreign_keys = ON");
}

function readTargetSchemaVersion(migrationsFolder: string): number | null {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  if (!fs.existsSync(journalPath)) {
    return null;
  }
  const raw = fs.readFileSync(journalPath, "utf8");
  const journal = JSON.parse(raw) as { entries?: unknown };
  if (!Array.isArray(journal.entries)) {
    return null;
  }
  return journal.entries.length;
}

export function ensureDatabaseMigrated(
  sqlite: Database.Database,
  db: AppDatabase,
  migrationsDirOverride?: string
): boolean {
  const migrationsFolder = resolveMigrationsDir(migrationsDirOverride);
  const targetVersion = readTargetSchemaVersion(migrationsFolder);
  if (targetVersion === null) {
    logger.warn("Jurnal migrasi tidak ditemukan; migrasi otomatis dilewati", {
      migrationsFolder,
    });
    return false;
  }

  const tableCheck = sqlite
    .prepare(
      "SELECT count(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name IN ('auth', 'ai_runs', '__drizzle_migrations')"
    )
    .get() as { cnt: number };
  const currentVersion = Number(sqlite.pragma("user_version", { simple: true }));

  if (tableCheck.cnt === 3 && currentVersion >= targetVersion) {
    return false;
  }

  migrate(db, { migrationsFolder });

  const updatedVersion = Number(sqlite.pragma("user_version", { simple: true }));
  if (Number.isInteger(targetVersion) && targetVersion > updatedVersion) {
    sqlite.pragma(`user_version = ${targetVersion}`);
  }

  logger.info("Migrasi database otomatis selesai", {
    userVersion: Math.max(targetVersion, updatedVersion),
  });
  return true;
}

export function createDbClient(dbPath: string): DbConnection {
  const dir = path.dirname(dbPath);
  if (dbPath !== ":memory:") {
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new Database(dbPath);
  configureSqlitePragmas(sqlite);

  const db = drizzle(sqlite, { schema: SCHEMA_TABLES });
  return { db, sqlite, dbPath };
}

function getOrCreateGlobalConnection(): DbConnection {
  const g = globalThis as GlobalWithDb;
  const targetPath = resolveDbPath();

  if (g[GLOBAL_DB_KEY] && g[GLOBAL_DB_KEY].dbPath === targetPath) {
    ensureDatabaseMigrated(g[GLOBAL_DB_KEY].sqlite, g[GLOBAL_DB_KEY].db);
    return g[GLOBAL_DB_KEY];
  }

  if (g[GLOBAL_DB_KEY]) {
    g[GLOBAL_DB_KEY].sqlite.close();
    g[GLOBAL_DB_KEY] = undefined;
  }

  const connection = createDbClient(targetPath);
  ensureDatabaseMigrated(connection.sqlite, connection.db);
  g[GLOBAL_DB_KEY] = connection;
  return connection;
}

export function getDb(): AppDatabase {
  return getOrCreateGlobalConnection().db;
}

export function getSqlite(): Database.Database {
  return getOrCreateGlobalConnection().sqlite;
}

export function closeDb(): void {
  const g = globalThis as GlobalWithDb;
  if (g[GLOBAL_DB_KEY]) {
    g[GLOBAL_DB_KEY].sqlite.close();
    g[GLOBAL_DB_KEY] = undefined;
  }
}
