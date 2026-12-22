import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { logger } from "@/lib/logger";
import { resolveDataDir } from "@/server/db/client";

const DRAFT_DIR_NAME = "_draft";
const SAFE_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function resolveUploadsBaseDir(dataDirOverride?: string): string {
  const dataDir = resolveDataDir(dataDirOverride);
  return path.resolve(dataDir, "uploads");
}

export function resolveDraftUploadsDir(dataDirOverride?: string): string {
  const uploadsBase = resolveUploadsBaseDir(dataDirOverride);
  const resolved = path.resolve(uploadsBase, DRAFT_DIR_NAME);
  if (!resolved.startsWith(`${uploadsBase}${path.sep}`)) {
    throw new Error("Jalur direktori draf lampiran tidak valid.");
  }
  return resolved;
}

export function resolveProjectUploadsFolder(
  projectId: string,
  dataDirOverride?: string
): string | null {
  if (!SAFE_SEGMENT_PATTERN.test(projectId) || projectId === DRAFT_DIR_NAME) {
    return null;
  }
  const uploadsBase = resolveUploadsBaseDir(dataDirOverride);
  const resolved = path.resolve(uploadsBase, projectId);
  if (!resolved.startsWith(`${uploadsBase}${path.sep}`)) {
    return null;
  }
  return resolved;
}

/**
 * Memastikan jalur relatif berada tepat di dalam `DATA_DIR/uploads/`.
 */
export function resolveAttachmentDiskPath(
  relativePath: string,
  dataDirOverride?: string
): string | null {
  if (!relativePath || path.isAbsolute(relativePath)) {
    return null;
  }
  const normalized = path.posix.normalize(relativePath.replaceAll("\\", "/"));
  if (
    !normalized.startsWith("uploads/") ||
    normalized.includes("..") ||
    normalized.includes("\0")
  ) {
    return null;
  }

  const dataDir = resolveDataDir(dataDirOverride);
  const uploadsBase = path.resolve(dataDir, "uploads");
  const resolved = path.resolve(dataDir, normalized);

  if (!resolved.startsWith(`${uploadsBase}${path.sep}`)) {
    return null;
  }

  return resolved;
}

export function buildDraftRelativePath(storedFilename: string): string {
  if (
    !storedFilename ||
    storedFilename.includes("/") ||
    storedFilename.includes("\\") ||
    storedFilename.includes("..")
  ) {
    throw new Error("Nama berkas tersimpan tidak valid.");
  }
  return path.posix.join("uploads", DRAFT_DIR_NAME, storedFilename);
}

export function buildProjectRelativePath(
  projectId: string,
  storedFilename: string
): string {
  if (!SAFE_SEGMENT_PATTERN.test(projectId) || projectId === DRAFT_DIR_NAME) {
    throw new Error("ID proyek tidak valid untuk jalur lampiran.");
  }
  if (
    !storedFilename ||
    storedFilename.includes("/") ||
    storedFilename.includes("\\") ||
    storedFilename.includes("..")
  ) {
    throw new Error("Nama berkas tersimpan tidak valid.");
  }
  return path.posix.join("uploads", projectId, storedFilename);
}

export function writeFileAtomic(targetPath: string, data: Buffer): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(dir, `.tmp-${crypto.randomUUID()}`);

  try {
    fs.writeFileSync(tempPath, data);
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Abaikan kegagalan pembersihan berkas sementara.
    }
    throw error;
  }
}

export function removeAttachmentFileSafe(
  relativePath: string,
  dataDirOverride?: string
): boolean {
  const resolved = resolveAttachmentDiskPath(relativePath, dataDirOverride);
  if (!resolved) {
    logger.warn("Lewati penghapusan berkas lampiran di luar batas uploads");
    return false;
  }

  try {
    fs.rmSync(resolved, { force: true });
    return true;
  } catch (error) {
    logger.warn("Gagal menghapus berkas lampiran", { error });
    return false;
  }
}

export function moveAttachmentFile(
  sourceRelativePath: string,
  targetRelativePath: string,
  dataDirOverride?: string
): boolean {
  const sourcePath = resolveAttachmentDiskPath(
    sourceRelativePath,
    dataDirOverride
  );
  const targetPath = resolveAttachmentDiskPath(
    targetRelativePath,
    dataDirOverride
  );
  if (!sourcePath || !targetPath) {
    throw new Error("Jalur pemindahan lampiran tidak valid.");
  }

  if (!fs.existsSync(sourcePath)) {
    return false;
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  try {
    fs.renameSync(sourcePath, targetPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "EXDEV") {
      fs.copyFileSync(sourcePath, targetPath);
      fs.rmSync(sourcePath, { force: true });
    } else {
      throw error;
    }
  }

  return true;
}

export interface MovedFileRecord {
  fromRelativePath: string;
  toRelativePath: string;
}

export function rollbackMovedFiles(
  moved: ReadonlyArray<MovedFileRecord>,
  dataDirOverride?: string
): void {
  for (let index = moved.length - 1; index >= 0; index -= 1) {
    const item = moved[index];
    if (!item) {
      continue;
    }
    try {
      moveAttachmentFile(
        item.toRelativePath,
        item.fromRelativePath,
        dataDirOverride
      );
    } catch (error) {
      logger.warn("Gagal mengembalikan berkas lampiran saat rollback", {
        error,
      });
    }
  }
}
