import fs from "node:fs";
import type { ModelMessage } from "ai";
import type { AttachmentRow } from "@/server/db/attachments";
import type { AppDatabase } from "@/server/db/client";
import {
  getProjectDecision,
  upsertProjectDecision,
} from "@/server/db/decisions";
import {
  getFirstUserMessage,
  hasPriorAssistantTextMessage,
} from "@/server/db/messages";
import { resolveAttachmentDiskPath } from "@/server/files/storage";
import { transitionProjectStage } from "./state-machine";

export type AnalisisTransitionTrigger = "button" | "router";
export type AnalisisTransitionIntent = "proceed" | "revise";

export interface AnalisisDescriptionDecision {
  text: string;
  input: string | null;
  intent: AnalisisTransitionIntent;
  trigger: AnalisisTransitionTrigger;
  decidedAt: string;
}

const VAGUE_IDEA_CHAR_LIMIT = 14;
const VAGUE_IDEA_WORD_LIMIT = 2;

/**
 * Deteksi ringan bila ide awal sangat kosong/singkat tanpa lampiran, sehingga
 * peran Analis diingatkan untuk mengajukan tepat satu pertanyaan penjelas.
 */
export function isAnalisisIdeaTooEmpty(
  text: string,
  attachmentCount: number
): boolean {
  if (attachmentCount > 0) {
    return false;
  }
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return true;
  }
  const words = normalized.split(" ").filter(Boolean);
  return (
    normalized.length <= VAGUE_IDEA_CHAR_LIMIT &&
    words.length <= VAGUE_IDEA_WORD_LIMIT
  );
}

export function buildAnalisisExtraInstruction(
  text: string,
  attachmentCount: number
): string | undefined {
  if (!isAnalisisIdeaTooEmpty(text, attachmentCount)) {
    return undefined;
  }
  return "Catatan: deskripsi ide pengguna terlalu singkat atau kosong untuk dianalisis lengkap. Ajukan tepat satu pertanyaan penjelas yang paling penting (tanpa daftar panjang atau kartu).";
}

export function buildAnalisisTransitionText(
  intent: AnalisisTransitionIntent,
  trigger: AnalisisTransitionTrigger
): string {
  if (trigger === "button") {
    return "Baik, tahap Analisis selesai dan proyek berpindah ke tahap **Fitur**. Daftar fitur interaktif akan disusun pada langkah tahap Fitur.";
  }
  if (intent === "revise") {
    return "Baik, masukan perubahanmu sudah disimpan sebagai acuan. Proyek berpindah ke tahap **Fitur**. Daftar fitur interaktif akan disusun pada langkah tahap Fitur.";
  }
  return "Baik, analisis disetujui dan proyek berpindah ke tahap **Fitur**. Daftar fitur interaktif akan disusun pada langkah tahap Fitur.";
}

export function hasPriorAssistantReplyInAnalisis(
  db: AppDatabase,
  projectId: string,
  beforeSeq: number
): boolean {
  return hasPriorAssistantTextMessage(db, projectId, beforeSeq);
}

/**
 * Menyimpan keputusan awal (`description`) saat berpindah dari Analisis ke Fitur,
 * mempertahankan teks ide asli dari prompt pertama pengguna.
 */
export function saveAnalisisDecisionAndAdvance(
  db: AppDatabase,
  input: {
    projectId: string;
    intent: AnalisisTransitionIntent;
    trigger: AnalisisTransitionTrigger;
    replyInput?: string | null;
    now?: Date;
  }
): AnalisisDescriptionDecision {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const existingDecision = getProjectDecision<unknown>(
    db,
    input.projectId,
    "description"
  );
  const firstUser = getFirstUserMessage(db, input.projectId);

  let originalText = firstUser?.content_md.trim() ?? "";
  if (typeof existingDecision === "string" && existingDecision.trim()) {
    originalText = existingDecision.trim();
  } else if (
    existingDecision &&
    typeof existingDecision === "object" &&
    typeof (existingDecision as Record<string, unknown>).text === "string"
  ) {
    const savedText = (
      (existingDecision as Record<string, unknown>).text as string
    ).trim();
    if (savedText) {
      originalText = savedText;
    }
  }

  const trimmedReply = input.replyInput?.trim() || null;

  const decision: AnalisisDescriptionDecision = {
    text: originalText,
    input: trimmedReply,
    intent: input.intent,
    trigger: input.trigger,
    decidedAt: nowIso,
  };

  transitionProjectStage(db, {
    projectId: input.projectId,
    from: "analisis",
    to: "fitur",
    explicitApproval: true,
    now,
  });

  upsertProjectDecision(db, input.projectId, "description", decision, now);
  return decision;
}

/**
 * Menyisipkan bagian gambar biner (`image` / `frame`) ke pesan pengguna terakhir
 * yang dihasilkan oleh `buildRoleContext`, bila model mendukung gambar.
 */
export function attachImagesToLatestUserMessage(
  modelMessages: ModelMessage[],
  attachmentRows: ReadonlyArray<AttachmentRow>,
  options: { modelSupportsImage: boolean; dataDirOverride?: string }
): ModelMessage[] {
  if (!options.modelSupportsImage || attachmentRows.length === 0) {
    return modelMessages;
  }

  const imageParts: Array<{ type: "image"; image: Buffer; mediaType?: string }> =
    [];
  for (const att of attachmentRows) {
    if (att.kind !== "image" && att.kind !== "frame") {
      continue;
    }
    const diskPath = resolveAttachmentDiskPath(
      att.path,
      options.dataDirOverride
    );
    if (!diskPath) {
      continue;
    }
    try {
      const buffer = fs.readFileSync(diskPath);
      imageParts.push({
        type: "image",
        image: buffer,
        mediaType: att.mime || "image/webp",
      });
    } catch {
      // Lewati berkas gambar yang tidak terbaca agar alur tetap berjalan.
    }
  }

  if (imageParts.length === 0) {
    return modelMessages;
  }

  const next = [...modelMessages];
  let lastUserIdx = -1;
  for (let i = next.length - 1; i >= 0; i -= 1) {
    if (next[i]?.role === "user") {
      lastUserIdx = i;
      break;
    }
  }

  if (lastUserIdx === -1) {
    return next;
  }

  const target = next[lastUserIdx];
  if (!target || target.role !== "user") {
    return next;
  }

  const baseText =
    typeof target.content === "string"
      ? target.content
      : target.content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n\n");

  next[lastUserIdx] = {
    role: "user",
    content: [
      {
        type: "text",
        text: baseText || "Tolong analisis gambar lampiran ini.",
      },
      ...imageParts,
    ],
  };

  return next;
}
