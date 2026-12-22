import crypto from "node:crypto";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  buildDraftRelativePath,
  buildProjectRelativePath,
  moveAttachmentFile,
  removeAttachmentFileSafe,
  resolveAttachmentDiskPath,
  resolveDraftUploadsDir,
  rollbackMovedFiles,
  writeFileAtomic,
  type MovedFileRecord,
} from "@/server/files/storage";
import { AttachmentProcessError } from "@/server/files/errors";
import type { ProcessedUploadResult } from "@/server/files/process";
import {
  ATTACHMENT_LIMITS,
  type AttachmentKind,
  type AttachmentSummary,
} from "@/types/attachments";
import type { AppDatabase } from "./client";
import { attachments } from "./schema";

const SAFE_ATTACHMENT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export const attachmentMetaSchema = z.object({
  modelId: z.string().trim().max(200).optional(),
  frameGroup: z.string().trim().max(128).optional(),
  frameLabel: z.string().trim().max(128).optional(),
});

export type AttachmentRow = typeof attachments.$inferSelect;

export function isSafeAttachmentId(id: string): boolean {
  return SAFE_ATTACHMENT_ID_PATTERN.test(id);
}

function normalizeKind(kind: string): AttachmentKind {
  if (kind === "image" || kind === "frame") {
    return kind;
  }
  return "document";
}

export function toAttachmentSummary(row: AttachmentRow): AttachmentSummary {
  const kind = normalizeKind(row.kind);
  return {
    id: row.id,
    project_id: row.project_id,
    message_id: row.message_id,
    kind,
    filename: row.filename,
    mime: row.mime,
    size_bytes: row.size_bytes,
    truncated: row.truncated === 1,
    frame_group: row.frame_group,
    frame_label: row.frame_label,
    token_estimate: row.token_estimate,
    created_at: row.created_at,
    thumb_url:
      kind === "image" || kind === "frame"
        ? `/api/attachments/${encodeURIComponent(row.id)}?thumb=1`
        : null,
  };
}

export function createDraftAttachment(
  db: AppDatabase,
  processed: ProcessedUploadResult,
  options?: {
    frameGroup?: string | null;
    frameLabel?: string | null;
    dataDirOverride?: string;
    now?: Date;
  }
): AttachmentSummary {
  const id = crypto.randomUUID();
  const storedFilename = `${crypto.randomUUID()}${processed.extension}`;
  const relativePath = buildDraftRelativePath(storedFilename);
  const draftDir = resolveDraftUploadsDir(options?.dataDirOverride);
  const targetDiskPath = path.join(draftDir, storedFilename);
  const nowIso = (options?.now ?? new Date()).toISOString();

  writeFileAtomic(targetDiskPath, processed.buffer);

  try {
    const inserted = db
      .insert(attachments)
      .values({
        id,
        project_id: null,
        message_id: null,
        kind: processed.kind,
        filename: processed.filename,
        mime: processed.mime,
        size_bytes: processed.sizeBytes,
        path: relativePath,
        extracted_text: processed.extractedText,
        truncated: processed.truncated ? 1 : 0,
        summary: null,
        frame_group: options?.frameGroup?.trim() || null,
        frame_label: options?.frameLabel?.trim() || null,
        token_estimate: processed.tokenEstimate,
        created_at: nowIso,
      })
      .returning()
      .get();

    return toAttachmentSummary(inserted);
  } catch (error) {
    removeAttachmentFileSafe(relativePath, options?.dataDirOverride);
    throw error;
  }
}

export function getAttachmentById(
  db: AppDatabase,
  attachmentId: string
): AttachmentRow | null {
  if (!isSafeAttachmentId(attachmentId)) {
    return null;
  }
  const row = db
    .select()
    .from(attachments)
    .where(eq(attachments.id, attachmentId))
    .get();
  return row ?? null;
}

export function getAttachmentsByIds(
  db: AppDatabase,
  attachmentIds: ReadonlyArray<string>
): AttachmentRow[] {
  const uniqueIds = Array.from(
    new Set(attachmentIds.filter((id) => isSafeAttachmentId(id)))
  );
  if (uniqueIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(attachments)
    .where(inArray(attachments.id, uniqueIds))
    .all();
}

export function deleteAttachment(
  db: AppDatabase,
  attachmentId: string,
  dataDirOverride?: string
): boolean {
  if (!isSafeAttachmentId(attachmentId)) {
    return false;
  }

  const deleted = db
    .delete(attachments)
    .where(eq(attachments.id, attachmentId))
    .returning({ id: attachments.id, path: attachments.path })
    .get();

  if (!deleted) {
    return false;
  }

  removeAttachmentFileSafe(deleted.path, dataDirOverride);
  return true;
}

export function listProjectAttachments(
  db: AppDatabase,
  projectId: string
): AttachmentRow[] {
  return db
    .select()
    .from(attachments)
    .where(eq(attachments.project_id, projectId))
    .all();
}

export function setAttachmentSummary(
  db: AppDatabase,
  attachmentId: string,
  summary: string
): void {
  if (!isSafeAttachmentId(attachmentId)) {
    return;
  }
  db.update(attachments)
    .set({ summary: summary.trim() })
    .where(eq(attachments.id, attachmentId))
    .run();
}

export function resolveAttachmentContentPath(
  row: AttachmentRow,
  dataDirOverride?: string
): string | null {
  return resolveAttachmentDiskPath(row.path, dataDirOverride);
}

/**
 * Memvalidasi daftar draf lampiran yang akan dikirim dalam satu pesan:
 * - seluruh ID harus ada
 * - seluruh baris masih berupa draf (`project_id IS NULL && message_id IS NULL`)
 * - bila ada gambar/frame sementara model teks saja, tolak dengan 422
 */
export function validateDraftAttachmentsForMessage(
  db: AppDatabase,
  attachmentIds: ReadonlyArray<string>,
  modelSupportsImage: boolean
): AttachmentRow[] {
  const uniqueIds = Array.from(new Set(attachmentIds));
  if (uniqueIds.length === 0) {
    return [];
  }

  for (const id of uniqueIds) {
    if (!isSafeAttachmentId(id)) {
      throw new AttachmentProcessError(
        "VALIDATION",
        "ID lampiran tidak valid.",
        422
      );
    }
  }

  const rows = getAttachmentsByIds(db, uniqueIds);
  if (rows.length !== uniqueIds.length) {
    throw new AttachmentProcessError(
      "VALIDATION",
      "Sebagian lampiran tidak ditemukan atau sudah kedaluwarsa.",
      422
    );
  }

  for (const row of rows) {
    if (row.project_id !== null || row.message_id !== null) {
      throw new AttachmentProcessError(
        "VALIDATION",
        "Lampiran sudah terpakai pada pesan lain.",
        422
      );
    }
  }

  const groupCounts = new Map<string, number>();
  let logicalSlots = 0;

  for (const row of rows) {
    const group = row.frame_group?.trim();
    if (group) {
      const nextCount = (groupCounts.get(group) ?? 0) + 1;
      if (nextCount > ATTACHMENT_LIMITS.maxFramesPerVideo) {
        throw new AttachmentProcessError(
          "VALIDATION",
          `Maksimal ${ATTACHMENT_LIMITS.maxFramesPerVideo} frame per rekaman layar.`,
          422
        );
      }
      if (nextCount === 1) {
        logicalSlots += 1;
      }
      groupCounts.set(group, nextCount);
    } else {
      logicalSlots += 1;
    }
  }

  if (logicalSlots > ATTACHMENT_LIMITS.maxPerMessage) {
    throw new AttachmentProcessError(
      "VALIDATION",
      `Maksimal ${ATTACHMENT_LIMITS.maxPerMessage} lampiran per pesan.`,
      422
    );
  }

  const hasImage = rows.some(
    (row) => row.kind === "image" || row.kind === "frame"
  );
  if (hasImage && !modelSupportsImage) {
    throw new AttachmentProcessError(
      "MODEL_UNSUPPORTED_INPUT",
      "Hapus gambar atau pilih model yang mendukung gambar",
      422
    );
  }

  return rows;
}

/**
 * Memindahkan berkas draf ke `uploads/<projectId>/` dan mengembalikan daftar pemetaan path baru.
 * Bila salah satu pemindahan gagal, seluruh berkas yang sempat dipindah dikembalikan ke draf.
 */
export function moveDraftRowsToProjectFolder(
  draftRows: ReadonlyArray<AttachmentRow>,
  projectId: string,
  dataDirOverride?: string
): {
  updates: Array<{ id: string; path: string }>;
  movedFiles: MovedFileRecord[];
} {
  const updates: Array<{ id: string; path: string }> = [];
  const movedFiles: MovedFileRecord[] = [];

  try {
    for (const row of draftRows) {
      const storedFilename = path.posix.basename(row.path);
      const targetRelativePath = buildProjectRelativePath(
        projectId,
        storedFilename
      );
      const didMove = moveAttachmentFile(
        row.path,
        targetRelativePath,
        dataDirOverride
      );
      if (!didMove) {
        throw new AttachmentProcessError(
          "VALIDATION",
          "Berkas lampiran tidak ditemukan di server. Unggah ulang lampiran.",
          422
        );
      }
      movedFiles.push({
        fromRelativePath: row.path,
        toRelativePath: targetRelativePath,
      });
      updates.push({ id: row.id, path: targetRelativePath });
    }
    return { updates, movedFiles };
  } catch (error) {
    rollbackMovedFiles(movedFiles, dataDirOverride);
    throw error;
  }
}
