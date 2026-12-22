import type { AppDatabase } from "@/server/db/client";
import type { GatewayRuntimeConfig } from "@/server/db/settings";
import {
  generateStructuredFromGateway,
  type GatewayStructuredResult,
} from "../gateway";
import { routerResultSchema, type RouterResult } from "../schemas";
import { createRoleDefinition } from "./types";

export const ROUTER_MAX_OUTPUT_TOKENS = 100;

export const routerRole = createRoleDefinition({
  id: "router",
  name: "Router",
  outputKind: "json",
  defaultTemperature: 0,
  defaultMaxOutputTokens: ROUTER_MAX_OUTPUT_TOKENS,
  instructions: [
    "Tugasmu hanya mengklasifikasikan maksud pesan terbaru pengguna terhadap tahap perancangan saat ini.",
    'Pilih tepat satu intent: "proceed" (pengguna setuju lanjut ke tahap berikutnya, mis. "oke lanjut", "gas", "setuju"), "discuss" (pengguna bertanya, berdiskusi, atau belum menyetujui lanjut, mis. "kenapa tidak pakai Prisma?", "apa bedanya?"), atau "revise" (pengguna meminta perubahan, penambahan, atau koreksi pada hasil tahap ini).',
    'Keluarkan hanya JSON valid sesuai skema {"intent": "proceed" | "discuss" | "revise", "reason"?: string maksimal 120 karakter}.',
    "Jaga alasan tetap singkat (satu kalimat ringkas) agar muat dalam batas keluaran kecil.",
  ],
});

export interface ClassifyIntentOptions {
  db: AppDatabase;
  modelId: string;
  userMessage: string;
  currentStage?: string;
  lastAssistantExcerpt?: string;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  configOverride?: GatewayRuntimeConfig;
}

/**
 * Mengklasifikasikan balasan pengguna menggunakan peran Router
 * dengan batas keluaran maksimal 100 token (PRD FR-35).
 */
export async function classifyUserIntent(
  options: ClassifyIntentOptions
): Promise<GatewayStructuredResult<RouterResult>> {
  const parts: string[] = [];
  if (options.currentStage?.trim()) {
    parts.push(`Tahap saat ini: ${options.currentStage.trim()}`);
  }
  if (options.lastAssistantExcerpt?.trim()) {
    parts.push(
      `Ringkasan pesan asisten sebelumnya:\n${options.lastAssistantExcerpt.trim().slice(0, 400)}`
    );
  }
  parts.push(`Pesan pengguna:\n${options.userMessage.trim()}`);

  return generateStructuredFromGateway({
    db: options.db,
    modelId: options.modelId,
    system: routerRole.systemPrompt,
    messages: [{ role: "user", content: parts.join("\n\n") }],
    schema: routerResultSchema,
    temperature: routerRole.defaultTemperature,
    maxOutputTokens: ROUTER_MAX_OUTPUT_TOKENS,
    abortSignal: options.abortSignal,
    timeoutMs: options.timeoutMs,
    headers: options.headers,
    fetch: options.fetch,
    configOverride: options.configOverride,
  });
}
