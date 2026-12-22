import type { AppDatabase } from "@/server/db/client";
import type { GatewayRuntimeConfig } from "@/server/db/settings";
import { generateTextFromGateway } from "../gateway";
import { createRoleDefinition } from "./types";

export const SUMMARIZER_DEFAULT_MAX_OUTPUT_TOKENS = 600;
export const ATTACHMENT_SUMMARY_MAX_OUTPUT_TOKENS = 350;

export const peringkasRole = createRoleDefinition({
  id: "peringkas",
  name: "Peringkas",
  outputKind: "text",
  defaultTemperature: 0.15,
  defaultMaxOutputTokens: SUMMARIZER_DEFAULT_MAX_OUTPUT_TOKENS,
  instructions: [
    "Ringkas percakapan lama atau isi lampiran menjadi poin padat, faktual, dan mudah dirujuk kembali.",
    "Pertahankan keputusan penting, batasan teknis, preferensi pengguna, kode fitur (mis. F-001), nama paket/teknologi, dan hal yang masih terbuka.",
    "Jangan menambah informasi baru atau opini; keluarkan hanya teks ringkasan dalam poin singkat.",
  ],
});

export interface SummarizerGatewayOptions {
  db: AppDatabase;
  modelId: string;
  abortSignal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
  fetch?: typeof fetch;
  configOverride?: GatewayRuntimeConfig;
}

export interface SummarizeConversationInput extends SummarizerGatewayOptions {
  previousSummary?: string | null;
  transcript: string;
  maxOutputTokens?: number;
}

export async function summarizeConversationWithGateway(
  input: SummarizeConversationInput
): Promise<string> {
  const parts: string[] = [];
  if (input.previousSummary?.trim()) {
    parts.push(`Ringkasan sebelumnya:\n${input.previousSummary.trim()}`);
  }
  parts.push(`Pesan yang harus digabungkan ke ringkasan:\n${input.transcript.trim()}`);
  parts.push(
    "Gabungkan menjadi satu ringkasan percakapan yang padat, faktual, dan tidak mengulang informasi. Pertahankan keputusan, angka, kode fitur, dan pertanyaan terbuka."
  );

  const result = await generateTextFromGateway({
    db: input.db,
    modelId: input.modelId,
    system: peringkasRole.systemPrompt,
    messages: [{ role: "user", content: parts.join("\n\n") }],
    temperature: peringkasRole.defaultTemperature,
    maxOutputTokens:
      input.maxOutputTokens ?? SUMMARIZER_DEFAULT_MAX_OUTPUT_TOKENS,
    abortSignal: input.abortSignal,
    timeoutMs: input.timeoutMs,
    headers: input.headers,
    fetch: input.fetch,
    configOverride: input.configOverride,
  });

  return result.text.trim();
}

export interface SummarizeAttachmentInput extends SummarizerGatewayOptions {
  filename: string;
  extractedText: string;
  maxOutputTokens?: number;
}

export async function summarizeAttachmentWithGateway(
  input: SummarizeAttachmentInput
): Promise<string> {
  const safeName = input.filename.replace(/["<>]/g, "");
  const excerpt = input.extractedText.slice(0, 24_000);
  const prompt = [
    `Buat ringkasan padat (maksimal 8 poin singkat) dari lampiran berikut agar dapat dirujuk ulang tanpa mengirim teks mentahnya.`,
    `<lampiran nama="${safeName}">\n${excerpt}\n</lampiran>`,
  ].join("\n\n");

  const result = await generateTextFromGateway({
    db: input.db,
    modelId: input.modelId,
    system: peringkasRole.systemPrompt,
    messages: [{ role: "user", content: prompt }],
    temperature: peringkasRole.defaultTemperature,
    maxOutputTokens:
      input.maxOutputTokens ?? ATTACHMENT_SUMMARY_MAX_OUTPUT_TOKENS,
    abortSignal: input.abortSignal,
    timeoutMs: input.timeoutMs,
    headers: input.headers,
    fetch: input.fetch,
    configOverride: input.configOverride,
  });

  return result.text.trim();
}
