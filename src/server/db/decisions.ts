import { and, asc, eq } from "drizzle-orm";
import type { ProjectStage } from "@/types/project";
import type { AppDatabase } from "./client";
import { decisions } from "./schema";

export type DecisionRecordMap = Record<string, unknown>;

export function stageSummaryDecisionKey(stage: ProjectStage): string {
  return `summary_${stage}`;
}

export function listProjectDecisions(
  db: AppDatabase,
  projectId: string
): DecisionRecordMap {
  const rows = db
    .select({
      key: decisions.key,
      valueJson: decisions.value_json,
    })
    .from(decisions)
    .where(eq(decisions.project_id, projectId))
    .orderBy(asc(decisions.key))
    .all();

  const result: DecisionRecordMap = {};
  for (const row of rows) {
    try {
      result[row.key] = JSON.parse(row.valueJson) as unknown;
    } catch {
      result[row.key] = row.valueJson;
    }
  }
  return result;
}

export function getProjectDecision<T = unknown>(
  db: AppDatabase,
  projectId: string,
  key: string
): T | null {
  const row = db
    .select({ valueJson: decisions.value_json })
    .from(decisions)
    .where(and(eq(decisions.project_id, projectId), eq(decisions.key, key)))
    .get();

  if (!row) {
    return null;
  }

  try {
    return JSON.parse(row.valueJson) as T;
  } catch {
    return row.valueJson as T;
  }
}

export function upsertProjectDecision(
  db: AppDatabase,
  projectId: string,
  key: string,
  value: unknown,
  now: Date = new Date()
): void {
  const nowIso = now.toISOString();
  const valueJson = JSON.stringify(value);
  db.insert(decisions)
    .values({
      project_id: projectId,
      key,
      value_json: valueJson,
      updated_at: nowIso,
    })
    .onConflictDoUpdate({
      target: [decisions.project_id, decisions.key],
      set: {
        value_json: valueJson,
        updated_at: nowIso,
      },
    })
    .run();
}

export function deleteProjectDecision(
  db: AppDatabase,
  projectId: string,
  key: string
): boolean {
  const res = db
    .delete(decisions)
    .where(and(eq(decisions.project_id, projectId), eq(decisions.key, key)))
    .run();
  return res.changes > 0;
}

export function getStageConversationSummary(
  db: AppDatabase,
  projectId: string,
  stage: ProjectStage
): string | null {
  const value = getProjectDecision<unknown>(
    db,
    projectId,
    stageSummaryDecisionKey(stage)
  );
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.text === "string" && rec.text.trim().length > 0) {
      return rec.text.trim();
    }
  }
  return null;
}

export function saveStageConversationSummary(
  db: AppDatabase,
  projectId: string,
  stage: ProjectStage,
  summaryText: string,
  now: Date = new Date()
): void {
  upsertProjectDecision(
    db,
    projectId,
    stageSummaryDecisionKey(stage),
    summaryText.trim(),
    now
  );
}
