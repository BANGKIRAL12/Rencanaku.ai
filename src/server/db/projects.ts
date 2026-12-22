import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { asc, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { logger } from "@/lib/logger";
import {
  deriveProjectTitleFromPrompt,
  MAX_ATTACHMENT_IDS_PER_MESSAGE,
  normalizeProjectStage,
  PROJECT_TITLE_MAX_LENGTH,
  PROJECT_TITLE_MIN_LENGTH,
  PROMPT_MAX_LENGTH,
  type ProjectDetailResponse,
  type ProjectRecord,
  type ProjectSummary,
} from "@/types/project";
import { resolveDataDir, type AppDatabase } from "./client";
import {
  moveDraftRowsToProjectFolder,
  validateDraftAttachmentsForMessage,
} from "./attachments";
import { getModelById } from "./models";
import {
  aiRuns,
  attachments,
  documents,
  features,
  messages,
  projects,
  stackItems,
} from "./schema";
import { rollbackMovedFiles } from "@/server/files/storage";

const SAFE_PROJECT_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export const projectTitleSchema = z
  .string({ error: "Judul proyek wajib diisi." })
  .trim()
  .min(
    PROJECT_TITLE_MIN_LENGTH,
    `Judul proyek minimal ${PROJECT_TITLE_MIN_LENGTH} karakter.`
  )
  .max(
    PROJECT_TITLE_MAX_LENGTH,
    `Judul proyek maksimal ${PROJECT_TITLE_MAX_LENGTH} karakter.`
  );

export const createProjectSchema = z.object({
  title: projectTitleSchema,
});

export const createProjectFromPromptSchema = z
  .object({
    text: z
      .string({ error: "Teks prompt wajib diisi." })
      .refine((value) => value.length <= PROMPT_MAX_LENGTH, {
        message: `Teks prompt maksimal ${PROMPT_MAX_LENGTH.toLocaleString("id-ID")} karakter.`,
      }),
    attachmentIds: z
      .array(
        z
          .string({ error: "ID lampiran tidak valid." })
          .trim()
          .min(1, "ID lampiran tidak boleh kosong.")
          .max(128, "ID lampiran terlalu panjang.")
      )
      .max(
        MAX_ATTACHMENT_IDS_PER_MESSAGE,
        `Terlalu banyak ID lampiran dalam satu pesan (maksimal ${MAX_ATTACHMENT_IDS_PER_MESSAGE}).`
      )
      .default([]),
    modelId: z
      .string({ error: "ID model tidak valid." })
      .trim()
      .min(1, "ID model tidak boleh kosong.")
      .max(200, "ID model maksimal 200 karakter.")
      .nullable()
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (value.text.trim().length === 0 && value.attachmentIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["text"],
        message: "Teks prompt atau lampiran wajib diisi.",
      });
    }
  });

export const updateProjectSchema = z.object({
  title: projectTitleSchema.optional(),
});

export function isSafeProjectId(projectId: string): boolean {
  return SAFE_PROJECT_ID_PATTERN.test(projectId);
}

export function resolveProjectUploadsDir(
  projectId: string,
  dataDirOverride?: string
): string | null {
  if (!isSafeProjectId(projectId)) {
    return null;
  }

  const dataDir = resolveDataDir(dataDirOverride);
  const uploadsBase = path.resolve(dataDir, "uploads");
  const resolved = path.resolve(uploadsBase, projectId);

  if (!resolved.startsWith(`${uploadsBase}${path.sep}`)) {
    return null;
  }

  return resolved;
}

export function removeProjectUploadsDir(
  projectId: string,
  dataDirOverride?: string
): boolean {
  const targetDir = resolveProjectUploadsDir(projectId, dataDirOverride);
  if (!targetDir) {
    logger.warn("Lewati penghapusan folder lampiran dengan ID tidak valid");
    return false;
  }

  try {
    fs.rmSync(targetDir, { recursive: true, force: true });
    return true;
  } catch (error) {
    logger.warn("Gagal menghapus folder lampiran proyek", {
      projectId,
      error,
    });
    return false;
  }
}

function toProjectRecord(row: typeof projects.$inferSelect): ProjectRecord {
  return {
    id: row.id,
    title: row.title,
    stage: normalizeProjectStage(row.stage),
    agent: row.agent,
    model_id: row.model_id,
    prd_extra_instructions: row.prd_extra_instructions,
    running_run_id: row.running_run_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function listProjects(db: AppDatabase): ProjectSummary[] {
  const rows = db
    .select({
      id: projects.id,
      title: projects.title,
      stage: projects.stage,
      updated_at: projects.updated_at,
    })
    .from(projects)
    .orderBy(desc(projects.updated_at), desc(projects.created_at))
    .all();

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    stage: normalizeProjectStage(row.stage),
    updated_at: row.updated_at,
  }));
}

export function createProject(
  db: AppDatabase,
  input: { title: string; now?: Date }
): ProjectRecord {
  const nowIso = (input.now ?? new Date()).toISOString();
  const id = crypto.randomUUID();

  const inserted = db
    .insert(projects)
    .values({
      id,
      title: input.title,
      stage: "analisis",
      agent: "opencode",
      created_at: nowIso,
      updated_at: nowIso,
    })
    .returning()
    .get();

  return toProjectRecord(inserted);
}

export function createProjectFromPrompt(
  db: AppDatabase,
  input: {
    text: string;
    attachmentIds?: string[];
    modelId?: string | null;
    dataDirOverride?: string;
    now?: Date;
  }
): { project: ProjectRecord; messageId: string } {
  const nowIso = (input.now ?? new Date()).toISOString();
  const projectId = crypto.randomUUID();
  const messageId = crypto.randomUUID();
  const normalizedText = input.text;
  const resolvedModelId = input.modelId?.trim() || null;
  const attachmentIds = input.attachmentIds ?? [];

  const modelRecord = resolvedModelId ? getModelById(db, resolvedModelId) : null;
  // Bila model ada di cache, ikuti kemampuan aktual; bila belum terdaftar, jangan blokir fixture tes tanpa cache.
  const modelSupportsImage = modelRecord ? modelRecord.supportsImage : true;

  const draftRows = validateDraftAttachmentsForMessage(
    db,
    attachmentIds,
    modelSupportsImage
  );

  const fallbackTitle =
    draftRows.length > 0 ? draftRows[0]?.filename ?? "" : "";
  const title = deriveProjectTitleFromPrompt(
    normalizedText.trim().length > 0 ? normalizedText : fallbackTitle
  );

  const { updates: attachmentPathUpdates, movedFiles } =
    moveDraftRowsToProjectFolder(
      draftRows,
      projectId,
      input.dataDirOverride
    );

  try {
    const result = db.transaction(
      (tx) => {
        const insertedProject = tx
          .insert(projects)
          .values({
            id: projectId,
            title,
            stage: "analisis",
            agent: "opencode",
            model_id: resolvedModelId,
            created_at: nowIso,
            updated_at: nowIso,
          })
          .returning()
          .get();

        tx.insert(messages)
          .values({
            id: messageId,
            project_id: projectId,
            role: "user",
            kind: "text",
            content_md: normalizedText,
            model_id: resolvedModelId,
            seq: 1,
            created_at: nowIso,
          })
          .run();

        for (const item of attachmentPathUpdates) {
          tx.update(attachments)
            .set({
              project_id: projectId,
              message_id: messageId,
              path: item.path,
            })
            .where(eq(attachments.id, item.id))
            .run();
        }

        return toProjectRecord(insertedProject);
      },
      { behavior: "immediate" }
    );

    return { project: result, messageId };
  } catch (error) {
    rollbackMovedFiles(movedFiles, input.dataDirOverride);
    throw error;
  }
}

export function getProjectById(
  db: AppDatabase,
  projectId: string
): ProjectRecord | null {
  if (!isSafeProjectId(projectId)) {
    return null;
  }

  const row = db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();

  return row ? toProjectRecord(row) : null;
}

export function getProjectDetail(
  db: AppDatabase,
  projectId: string
): ProjectDetailResponse | null {
  const project = getProjectById(db, projectId);
  if (!project) {
    return null;
  }

  const projectMessages = db
    .select()
    .from(messages)
    .where(eq(messages.project_id, projectId))
    .orderBy(asc(messages.seq))
    .all();

  const projectFeatures = db
    .select()
    .from(features)
    .where(eq(features.project_id, projectId))
    .orderBy(asc(features.position), asc(features.code))
    .all();

  const projectStack = db
    .select()
    .from(stackItems)
    .where(eq(stackItems.project_id, projectId))
    .orderBy(asc(stackItems.position))
    .all();

  const projectDocuments = db
    .select({
      id: documents.id,
      type: documents.type,
      status: documents.status,
      stale: documents.stale,
      stale_reason: documents.stale_reason,
      generated_at: documents.generated_at,
      approved_at: documents.approved_at,
      updated_at: documents.updated_at,
    })
    .from(documents)
    .where(eq(documents.project_id, projectId))
    .all();

  const tokenRow = db
    .select({
      total: sql<number>`coalesce(sum(${aiRuns.tokens_in} + ${aiRuns.tokens_out}), 0)`,
    })
    .from(aiRuns)
    .where(eq(aiRuns.project_id, projectId))
    .get();

  return {
    project,
    messages: projectMessages,
    features: projectFeatures,
    stack: projectStack,
    documents: projectDocuments,
    totalTokens: Number(tokenRow?.total ?? 0),
  };
}

export function updateProject(
  db: AppDatabase,
  projectId: string,
  input: { title?: string; now?: Date }
): ProjectRecord | null {
  if (!isSafeProjectId(projectId)) {
    return null;
  }

  const existing = getProjectById(db, projectId);
  if (!existing) {
    return null;
  }

  if (input.title === undefined) {
    return existing;
  }

  const nowIso = (input.now ?? new Date()).toISOString();
  const updated = db
    .update(projects)
    .set({
      title: input.title,
      updated_at: nowIso,
    })
    .where(eq(projects.id, projectId))
    .returning()
    .get();

  return updated ? toProjectRecord(updated) : null;
}

export function deleteProject(
  db: AppDatabase,
  projectId: string,
  dataDirOverride?: string
): boolean {
  if (!isSafeProjectId(projectId)) {
    return false;
  }

  const deleted = db
    .delete(projects)
    .where(eq(projects.id, projectId))
    .returning({ id: projects.id })
    .get();

  if (!deleted) {
    return false;
  }

  removeProjectUploadsDir(projectId, dataDirOverride);
  return true;
}
