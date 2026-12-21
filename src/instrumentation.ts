export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const [
    { ensureDatabaseMigrated, getDb, getSqlite, resolveDataDir },
    { runStartupTasks },
    { logger },
  ] = await Promise.all([
    import("./server/db/client"),
    import("./server/db/startup"),
    import("./lib/logger"),
  ]);

  try {
    const db = getDb();
    const sqlite = getSqlite();
    ensureDatabaseMigrated(sqlite, db);
    runStartupTasks(db, resolveDataDir());
  } catch (error) {
    logger.error("Gagal menjalankan tugas startup", { error });
  }
}
