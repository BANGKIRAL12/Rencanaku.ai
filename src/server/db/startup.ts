import fs from "node:fs";
import path from "node:path";
import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { logger } from "@/lib/logger";
import type { AppDatabase } from "./client";
import { aiRuns, attachments, loginAttempts, projects } from "./schema";

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface StartupTaskSummary {
  failedRuns: number;
  clearedProjects: number;
  deletedDraftAttachments: number;
  deletedDraftFiles: number;
  deletedLoginAttempts: number;
}

export interface StartupTaskOptions {
  now?: Date;
}

function safeDeleteDataFile(dataDir: string, relativePath: string): boolean {
  if (!relativePath || path.isAbsolute(relativePath)) {
    return false;
  }

  const baseDir = path.resolve(dataDir);
  const resolved = path.resolve(baseDir, relativePath);
  if (!resolved.startsWith(`${baseDir}${path.sep}`)) {
    logger.warn("Lewati penghapusan berkas di luar DATA_DIR", {
      relativePath,
    });
    return false;
  }

  try {
    fs.rmSync(resolved, { force: true });
    return true;
  } catch (error) {
    logger.warn("Gagal menghapus berkas lampiran draf", {
      relativePath,
      error,
    });
    return false;
  }
}

export function runStartupTasks(
  db: AppDatabase,
  dataDir: string,
  options?: StartupTaskOptions
): StartupTaskSummary {
  const now = options?.now ?? new Date();
  const nowIso = now.toISOString();
  const cutoffIso = new Date(now.getTime() - TWENTY_FOUR_HOURS_MS).toISOString();

  const runRecovery = db.transaction((tx) => {
    const updatedRuns = tx
      .update(aiRuns)
      .set({
        status: "gagal",
        error_code: "INTERRUPTED_BY_RESTART",
        finished_at: nowIso,
      })
      .where(eq(aiRuns.status, "berjalan"))
      .returning({ id: aiRuns.id })
      .all();

    const updatedProjects = tx
      .update(projects)
      .set({ running_run_id: null })
      .where(isNotNull(projects.running_run_id))
      .returning({ id: projects.id })
      .all();

    return {
      failedRuns: updatedRuns.length,
      clearedProjects: updatedProjects.length,
    };
  });

  const staleDrafts = db
    .select({ id: attachments.id, path: attachments.path })
    .from(attachments)
    .where(
      and(
        isNull(attachments.project_id),
        isNull(attachments.message_id),
        lt(attachments.created_at, cutoffIso)
      )
    )
    .all();

  let deletedDraftFiles = 0;
  for (const draft of staleDrafts) {
    if (safeDeleteDataFile(dataDir, draft.path)) {
      deletedDraftFiles += 1;
    }
  }

  let deletedDraftAttachments = 0;
  if (staleDrafts.length > 0) {
    const draftIds = staleDrafts.map((item) => item.id);
    const deletedRows = db
      .delete(attachments)
      .where(inArray(attachments.id, draftIds))
      .returning({ id: attachments.id })
      .all();
    deletedDraftAttachments = deletedRows.length;
  }

  const deletedAttempts = db
    .delete(loginAttempts)
    .where(lt(loginAttempts.at, cutoffIso))
    .returning({ id: loginAttempts.id })
    .all();

  const summary: StartupTaskSummary = {
    failedRuns: runRecovery.failedRuns,
    clearedProjects: runRecovery.clearedProjects,
    deletedDraftAttachments,
    deletedDraftFiles,
    deletedLoginAttempts: deletedAttempts.length,
  };

  logger.info("Tugas startup selesai", { ...summary });
  return summary;
}
