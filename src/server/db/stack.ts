import crypto from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { AppDatabase } from "@/server/db/client";
import { stackItems } from "@/server/db/schema";
import {
  STACK_CUSTOM_MAX_LENGTH,
  type StackConfirmRow,
} from "@/types/stack";

export const stackWizardAnswerEntrySchema = z.object({
  value: z.string().trim().min(1, "Nilai jawaban wajib diisi.").max(200),
  custom: z
    .string()
    .max(
      STACK_CUSTOM_MAX_LENGTH,
      `Jawaban lainnya maksimal ${STACK_CUSTOM_MAX_LENGTH} karakter.`
    )
    .optional(),
});

export const stackWizardStateSchema = z.object({
  currentIndex: z.number().int().min(0).max(50).default(0),
  answers: z.record(z.string(), stackWizardAnswerEntrySchema).default({}),
  submitted: z.boolean().optional(),
  submittedAt: z.string().optional(),
});

export const stackConfirmStateSchema = z.object({
  approved: z.boolean().optional(),
  approvedAt: z.string().optional(),
  continueUnverified: z.boolean().optional(),
});

export interface StackItemRecord {
  id: string;
  project_id: string;
  layer: string;
  name: string;
  ecosystem: string;
  version: string;
  reason: string;
  verified: number;
  verified_at: string | null;
  meta_json: string;
  position: number;
}

export function listProjectStackItems(
  db: AppDatabase,
  projectId: string
): StackItemRecord[] {
  return db
    .select()
    .from(stackItems)
    .where(eq(stackItems.project_id, projectId))
    .orderBy(asc(stackItems.position))
    .all();
}

export function replaceProjectStackItems(
  db: AppDatabase,
  projectId: string,
  rows: ReadonlyArray<StackConfirmRow>,
  options: { allowUnverified?: boolean } = {}
): StackItemRecord[] {
  const inserted: StackItemRecord[] = [];

  db.delete(stackItems).where(eq(stackItems.project_id, projectId)).run();

  rows.forEach((row, index) => {
    const isVerified =
      row.verified &&
      !options.allowUnverified &&
      row.status !== "unverified" &&
      row.status !== "unreachable";
    const metaPayload = {
      choice: row.choice,
      purpose: row.purpose,
      status: isVerified ? row.status : row.status === "unreachable" ? "unreachable" : "unverified",
      warnings: row.warnings,
      ...(row.deprecated !== undefined ? { deprecated: row.deprecated } : {}),
      ...(row.lastReleaseAt !== undefined ? { lastReleaseAt: row.lastReleaseAt } : {}),
      ...(row.enginesNode !== undefined ? { enginesNode: row.enginesNode } : {}),
      ...(row.peerDependencies ? { peerDependencies: row.peerDependencies } : {}),
      ...(row.resolvedFrom ? { resolvedFrom: row.resolvedFrom } : {}),
    };
    const record: StackItemRecord = {
      id: `stk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`,
      project_id: projectId,
      layer: row.layer,
      name: row.name,
      ecosystem: row.ecosystem,
      version: row.version,
      reason: row.reason,
      verified: isVerified ? 1 : 0,
      verified_at: isVerified ? (row.verifiedAt ?? new Date().toISOString()) : null,
      meta_json: JSON.stringify(metaPayload),
      position: index,
    };
    db.insert(stackItems).values(record).run();
    inserted.push(record);
  });

  return inserted;
}
