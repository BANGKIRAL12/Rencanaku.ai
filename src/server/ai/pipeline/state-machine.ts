import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/server/db/client";
import { projects } from "@/server/db/schema";
import {
  normalizeProjectStage,
  PROJECT_STAGES,
  type ProjectStage,
} from "@/types/project";
import type { ProjectActionName, ProjectActionPayload } from "@/types/actions";
import { AiGatewayError } from "../schemas";

export const STAGE_ORDER: readonly ProjectStage[] = PROJECT_STAGES;

export const NEXT_STAGE_MAP: Record<ProjectStage, ProjectStage | null> = {
  analisis: "fitur",
  fitur: "stack",
  stack: "verifikasi",
  verifikasi: "style",
  style: "prd",
  prd: "plan",
  plan: "design",
  design: "prompts",
  prompts: null,
};

/**
 * Aksi yang aktif hingga Step S-19. Aksi tahap berikutnya sudah ada di union
 * agar penolakan tahap yang salah mengembalikan 409 CONFLICT.
 */
export const ACTIVE_ACTIONS: ReadonlySet<ProjectActionName> = new Set([
  "proceed",
  "submit_features",
  "confirm_features",
  "submit_stack_answers",
  "approve_stack",
  "retry_stack_verification",
  "continue_unverified_stack",
]);

export function getStageIndex(stage: ProjectStage): number {
  return STAGE_ORDER.indexOf(stage);
}

export function getNextStage(stage: ProjectStage): ProjectStage | null {
  return NEXT_STAGE_MAP[stage];
}

/**
 * Memeriksa apakah perpindahan tahap valid: hanya maju tepat satu langkah
 * melalui persetujuan eksplisit. Tahap tidak boleh mundur atau dilewati.
 */
export function canTransitionStage(
  from: ProjectStage,
  to: ProjectStage,
  explicitApproval: boolean = false
): boolean {
  if (!explicitApproval) {
    return false;
  }
  return NEXT_STAGE_MAP[from] === to;
}

export function assertValidTransition(
  from: ProjectStage,
  to: ProjectStage,
  explicitApproval: boolean
): void {
  if (!explicitApproval) {
    throw new AiGatewayError(
      "CONFLICT",
      "Perpindahan tahap memerlukan persetujuan eksplisit.",
      409
    );
  }
  if (NEXT_STAGE_MAP[from] !== to) {
    throw new AiGatewayError(
      "CONFLICT",
      `Tidak dapat berpindah dari tahap "${from}" ke "${to}".`,
      409
    );
  }
}

export const documentActionTypeSchema = z.enum(["prd", "plan", "design"]);

export const projectActionSchema: z.ZodType<ProjectActionPayload> =
  z.discriminatedUnion("action", [
    z.object({
      action: z.literal("proceed"),
    }),
    z.object({
      action: z.literal("submit_features"),
      messageId: z.string().trim().min(1, "ID pesan wajib diisi.").max(128),
      selections: z.record(z.string(), z.boolean()),
      extras: z
        .array(
          z.object({
            text: z.string().max(200, "Fitur tambahan maksimal 200 karakter."),
            checked: z.boolean(),
          })
        )
        .max(100),
      note: z.string().max(5000, "Catatan maksimal 5000 karakter.").default(""),
    }),
    z.object({
      action: z.literal("confirm_features"),
    }),
    z.object({
      action: z.literal("submit_stack_answers"),
      messageId: z.string().trim().min(1, "ID pesan wajib diisi.").max(128),
      answers: z.record(
        z.string(),
        z.object({
          value: z.string().trim().min(1, "Jawaban wajib dipilih."),
          custom: z.string().max(500).optional(),
        })
      ),
    }),
    z.object({
      action: z.literal("approve_stack"),
      allowUnverified: z.boolean().optional(),
    }),
    z.object({
      action: z.literal("retry_stack_verification"),
    }),
    z.object({
      action: z.literal("continue_unverified_stack"),
    }),
    z.object({
      action: z.literal("select_style"),
      messageId: z.string().trim().min(1, "ID pesan wajib diisi.").max(128),
      optionId: z.string().trim().min(1).max(128).optional(),
      custom: z.string().max(2000).optional(),
    }),
    z.object({
      action: z.literal("approve_style"),
    }),
    z.object({
      action: z.literal("generate_document"),
      type: documentActionTypeSchema,
    }),
    z.object({
      action: z.literal("approve_document"),
      type: documentActionTypeSchema,
    }),
    z.object({
      action: z.literal("refresh_document"),
      type: documentActionTypeSchema,
    }),
    z.object({
      action: z.literal("generate_prompts"),
    }),
  ]);

export function getAllowedStagesForAction(
  payload: ProjectActionPayload
): ReadonlyArray<ProjectStage> {
  switch (payload.action) {
    case "proceed":
      return ["analisis"];
    case "submit_features":
    case "confirm_features":
      return ["fitur"];
    case "submit_stack_answers":
      return ["stack"];
    case "approve_stack":
    case "retry_stack_verification":
    case "continue_unverified_stack":
      return ["verifikasi"];
    case "select_style":
    case "approve_style":
      return ["style"];
    case "generate_document":
    case "approve_document":
      return [payload.type];
    case "refresh_document": {
      const minIndex = getStageIndex(payload.type);
      return STAGE_ORDER.slice(minIndex);
    }
    case "generate_prompts":
      return ["prompts"];
  }
}

export function isActionAllowedForStage(
  stage: ProjectStage,
  payload: ProjectActionPayload
): boolean {
  return getAllowedStagesForAction(payload).includes(stage);
}

/**
 * Memastikan aksi cocok dengan tahap proyek saat ini.
 * Mengembalikan 409 CONFLICT bila tahap tidak sesuai atau aksi belum aktif.
 */
export function assertActionAllowedForStage(
  stage: ProjectStage,
  payload: ProjectActionPayload
): void {
  if (!isActionAllowedForStage(stage, payload)) {
    throw new AiGatewayError(
      "CONFLICT",
      `Aksi "${payload.action}" tidak sesuai dengan tahap proyek saat ini ("${stage}").`,
      409
    );
  }

  if (!ACTIVE_ACTIONS.has(payload.action)) {
    throw new AiGatewayError(
      "CONFLICT",
      `Aksi "${payload.action}" belum tersedia pada tahap ini.`,
      409
    );
  }
}

/**
 * Memindahkan tahap proyek secara atomik di database dengan pengecekan
 * tahap asal agar perpindahan tidak terjadi ganda atau melompati tahap.
 */
export function transitionProjectStage(
  db: AppDatabase,
  input: {
    projectId: string;
    from: ProjectStage;
    to: ProjectStage;
    explicitApproval: boolean;
    now?: Date;
  }
): ProjectStage {
  assertValidTransition(input.from, input.to, input.explicitApproval);
  const nowIso = (input.now ?? new Date()).toISOString();

  const updated = db.transaction(
    (tx) => {
      const row = tx
        .select({ id: projects.id, stage: projects.stage })
        .from(projects)
        .where(eq(projects.id, input.projectId))
        .get();

      if (!row) {
        throw new AiGatewayError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
      }

      const currentStage = normalizeProjectStage(row.stage);
      if (currentStage !== input.from) {
        throw new AiGatewayError(
          "CONFLICT",
          `Tahap proyek sudah berubah menjadi "${currentStage}". Muat ulang halaman untuk sinkronisasi.`,
          409
        );
      }

      const res = tx
        .update(projects)
        .set({ stage: input.to, updated_at: nowIso })
        .where(
          and(eq(projects.id, input.projectId), eq(projects.stage, input.from))
        )
        .run();

      if (res.changes === 0) {
        throw new AiGatewayError(
          "CONFLICT",
          "Gagal memindahkan tahap proyek karena konflik status.",
          409
        );
      }

      return input.to;
    },
    { behavior: "immediate" }
  );

  return updated;
}
