import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { countTokens } from "gpt-tokenizer";
import type { AppDatabase } from "@/server/db/client";
import { getModelById } from "@/server/db/models";
import { aiRuns, projects } from "@/server/db/schema";
import { AiGatewayError } from "./schemas";

export type AiRunStatus = "berjalan" | "selesai" | "gagal" | "dibatalkan";

export interface RunUsageTotals {
  tokensIn: number;
  tokensOut: number;
  estimated: boolean;
}

export interface ActiveAiRun {
  id: string;
  projectId: string;
  role: string;
  stage: string;
  modelId: string;
  startedAt: string;
  abortController: AbortController;
  detachExternalAbort: () => void;
}

interface ActiveRunRegistryEntry {
  runId: string;
  controller: AbortController;
}

const ACTIVE_RUNS_KEY = "__rencanaku_active_ai_runs__";

type GlobalWithRuns = typeof globalThis & {
  [ACTIVE_RUNS_KEY]?: Map<string, ActiveRunRegistryEntry>;
};

function getActiveRunsMap(): Map<string, ActiveRunRegistryEntry> {
  const g = globalThis as GlobalWithRuns;
  if (!g[ACTIVE_RUNS_KEY]) {
    g[ACTIVE_RUNS_KEY] = new Map<string, ActiveRunRegistryEntry>();
  }
  return g[ACTIVE_RUNS_KEY];
}

export function estimateTextTokens(text: string): number {
  if (!text) {
    return 0;
  }
  try {
    return countTokens(text);
  } catch {
    // Perkiraan darurat bila tokenizer gagal memproses karakter tak lazim.
    return Math.ceil(text.length / 4);
  }
}

export function estimateMessagesTokens(
  system: string | undefined,
  messages: ReadonlyArray<{ role: string; content: unknown }>
): number {
  let total = system ? estimateTextTokens(system) : 0;
  for (const msg of messages) {
    if (typeof msg.content === "string") {
      total += estimateTextTokens(msg.content);
    } else if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part && typeof part === "object") {
          const rec = part as Record<string, unknown>;
          if (rec.type === "text" && typeof rec.text === "string") {
            total += estimateTextTokens(rec.text);
          } else {
            // Perkiraan kasar bagian non-teks (mis. gambar).
            total += 256;
          }
        }
      }
    }
    // Overhead kecil per pesan format chat.
    total += 4;
  }
  return total;
}

export function calculateCostEstimate(
  db: AppDatabase,
  modelId: string,
  tokensIn: number,
  tokensOut: number
): number | null {
  const model = getModelById(db, modelId);
  if (!model) {
    return null;
  }
  if (model.priceIn === null && model.priceOut === null) {
    return null;
  }
  const safeIn = Math.max(0, tokensIn);
  const safeOut = Math.max(0, tokensOut);
  const cost =
    (safeIn * (model.priceIn ?? 0) + safeOut * (model.priceOut ?? 0)) /
    1_000_000;
  return Number.isFinite(cost) ? cost : null;
}

/**
 * Mengunci satu run AI aktif per proyek secara atomik (`projects.running_run_id`)
 * sekaligus mencatat baris awal `ai_runs` berstatus `berjalan`.
 * Run kedua pada proyek yang sama ditolak dengan 409 `RUN_IN_PROGRESS`.
 */
export function acquireProjectRun(
  db: AppDatabase,
  input: {
    projectId: string;
    role: string;
    stage: string;
    modelId: string;
    externalSignal?: AbortSignal;
    now?: Date;
  }
): ActiveAiRun {
  const nowIso = (input.now ?? new Date()).toISOString();
  const runId = crypto.randomUUID();

  db.transaction(
    (tx) => {
      const existing = tx
        .select({
          id: projects.id,
          runningRunId: projects.running_run_id,
        })
        .from(projects)
        .where(eq(projects.id, input.projectId))
        .get();

      if (!existing) {
        throw new AiGatewayError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
      }

      const locked = tx
        .update(projects)
        .set({ running_run_id: runId })
        .where(
          and(eq(projects.id, input.projectId), isNull(projects.running_run_id))
        )
        .run();

      if (locked.changes === 0) {
        throw new AiGatewayError(
          "RUN_IN_PROGRESS",
          "Masih ada proses AI yang sedang berjalan pada proyek ini.",
          409
        );
      }

      tx.insert(aiRuns)
        .values({
          id: runId,
          project_id: input.projectId,
          role: input.role,
          stage: input.stage,
          model_id: input.modelId,
          status: "berjalan",
          tokens_in: 0,
          tokens_out: 0,
          usage_estimated: 0,
          cost_estimate: null,
          error_code: null,
          started_at: nowIso,
          finished_at: null,
        })
        .run();
    },
    { behavior: "immediate" }
  );

  const abortController = new AbortController();
  const activeMap = getActiveRunsMap();
  activeMap.set(input.projectId, { runId, controller: abortController });

  const onExternalAbort = (): void => {
    if (!abortController.signal.aborted) {
      abortController.abort(input.externalSignal?.reason);
    }
  };

  if (input.externalSignal) {
    if (input.externalSignal.aborted) {
      onExternalAbort();
    } else {
      input.externalSignal.addEventListener("abort", onExternalAbort, {
        once: true,
      });
    }
  }

  return {
    id: runId,
    projectId: input.projectId,
    role: input.role,
    stage: input.stage,
    modelId: input.modelId,
    startedAt: nowIso,
    abortController,
    detachExternalAbort() {
      input.externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

/**
 * Menghentikan run aktif untuk suatu proyek (bila ada di memori proses ini).
 */
export function cancelProjectRun(projectId: string): boolean {
  const activeMap = getActiveRunsMap();
  const entry = activeMap.get(projectId);
  if (!entry) {
    return false;
  }
  if (!entry.controller.signal.aborted) {
    entry.controller.abort();
  }
  return true;
}

export function getActiveRunId(projectId: string): string | null {
  return getActiveRunsMap().get(projectId)?.runId ?? null;
}

/**
 * Menyelesaikan pencatatan `ai_runs` dan melepas kunci `projects.running_run_id`
 * hanya bila masih dimiliki oleh run ini.
 */
export function finishProjectRun(
  db: AppDatabase,
  run: ActiveAiRun,
  outcome: {
    status: Exclude<AiRunStatus, "berjalan">;
    usage?: RunUsageTotals;
    errorCode?: string | null;
    now?: Date;
  }
): { costEstimate: number | null } {
  run.detachExternalAbort();

  const activeMap = getActiveRunsMap();
  const currentEntry = activeMap.get(run.projectId);
  if (currentEntry && currentEntry.runId === run.id) {
    activeMap.delete(run.projectId);
  }

  const nowIso = (outcome.now ?? new Date()).toISOString();
  const tokensIn = Math.max(0, Math.round(outcome.usage?.tokensIn ?? 0));
  const tokensOut = Math.max(0, Math.round(outcome.usage?.tokensOut ?? 0));
  const usageEstimated = outcome.usage?.estimated ? 1 : 0;
  const costEstimate = calculateCostEstimate(
    db,
    run.modelId,
    tokensIn,
    tokensOut
  );

  db.transaction(
    (tx) => {
      tx.update(aiRuns)
        .set({
          status: outcome.status,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          usage_estimated: usageEstimated,
          cost_estimate: costEstimate,
          error_code: outcome.errorCode ?? null,
          finished_at: nowIso,
        })
        .where(eq(aiRuns.id, run.id))
        .run();

      tx.update(projects)
        .set({ running_run_id: null })
        .where(
          and(
            eq(projects.id, run.projectId),
            eq(projects.running_run_id, run.id)
          )
        )
        .run();
    },
    { behavior: "immediate" }
  );

  return { costEstimate };
}
