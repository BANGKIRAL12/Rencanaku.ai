import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  FEATURE_EXTRA_MAX_LENGTH,
  FEATURE_NOTE_MAX_LENGTH,
  isFeatureDefaultSelected,
  type FeatureEffort,
  type FeatureRecord,
  type FeatureSource,
  type FeatureTier,
} from "@/types/features";
import type { AppDatabase } from "./client";
import { getProjectDecision, upsertProjectDecision } from "./decisions";
import { features } from "./schema";

export const DELETED_FEATURE_CODES_KEY = "deleted_feature_codes";

const FEATURE_CODE_PATTERN = /^F-(\d+)$/i;

const deletedFeatureCodesSchema = z.array(z.string().trim().min(1));

export const featureCardStateSchema = z.object({
  selections: z.record(z.string(), z.boolean()),
  extras: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(128).optional(),
        text: z
          .string()
          .max(
            FEATURE_EXTRA_MAX_LENGTH,
            `Fitur tambahan maksimal ${FEATURE_EXTRA_MAX_LENGTH} karakter.`
          ),
        checked: z.boolean(),
      })
    )
    .max(100, "Maksimal 100 baris fitur tambahan."),
  note: z
    .string()
    .max(
      FEATURE_NOTE_MAX_LENGTH,
      `Catatan untuk AI maksimal ${FEATURE_NOTE_MAX_LENGTH} karakter.`
    ),
  submitted: z.boolean().optional(),
  submittedAt: z.string().optional(),
});

export interface DraftFeatureInput {
  name: string;
  description: string;
  category: string;
  tier: FeatureTier;
  effort: FeatureEffort;
  source: FeatureSource;
}

/**
 * Mengambil nomor urut integer dari kode fitur `F-001`.
 * Mengembalikan null bila format tidak sesuai.
 */
export function parseFeatureCodeNumber(code: string): number | null {
  const trimmed = code.trim();
  const match = FEATURE_CODE_PATTERN.exec(trimmed);
  if (!match || !match[1]) {
    return null;
  }
  const num = Number.parseInt(match[1], 10);
  if (!Number.isSafeInteger(num) || num <= 0) {
    return null;
  }
  return num;
}

/**
 * Memformat nomor urut menjadi kode `F-001` (padding minimal 3 digit).
 */
export function formatFeatureCode(num: number): string {
  const safe = Math.max(1, Math.floor(num));
  return `F-${String(safe).padStart(3, "0")}`;
}

/**
 * Mengalokasikan kode fitur baru berurutan berdasarkan nomor tertinggi dari
 * gabungan kode yang sedang ada dan kode yang pernah dihapus.
 * Kode fitur tidak pernah dipakai ulang.
 */
export function allocateNextFeatureCodes(
  existingCodes: ReadonlyArray<string>,
  deletedCodes: ReadonlyArray<string>,
  count: number
): string[] {
  const safeCount = Math.max(0, Math.floor(count));
  if (safeCount === 0) {
    return [];
  }

  let maxNumber = 0;
  for (const code of existingCodes) {
    const parsed = parseFeatureCodeNumber(code);
    if (parsed !== null && parsed > maxNumber) {
      maxNumber = parsed;
    }
  }
  for (const code of deletedCodes) {
    const parsed = parseFeatureCodeNumber(code);
    if (parsed !== null && parsed > maxNumber) {
      maxNumber = parsed;
    }
  }

  const allocated: string[] = [];
  for (let i = 1; i <= safeCount; i += 1) {
    allocated.push(formatFeatureCode(maxNumber + i));
  }
  return allocated;
}

/**
 * Menormalkan nama fitur untuk keperluan deduplikasi:
 * huruf kecil, buang diakritik, buang tanda baca, rapikan spasi.
 */
export function normalizeFeatureName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function shouldPreferDuplicate<
  T extends { source: FeatureSource; tier: FeatureTier },
>(candidate: T, existing: T): boolean {
  if (candidate.source !== existing.source) {
    return candidate.source === "user";
  }
  if (candidate.tier !== existing.tier) {
    return candidate.tier === "MVP";
  }
  return false;
}

/**
 * Menghapus duplikasi fitur berdasarkan nama ternormalisasi.
 * Bila ditemukan duplikat, fitur sumber `user` diprioritaskan di atas `ai`,
 * lalu tingkat `MVP` diprioritaskan di atas `Lanjutan`.
 */
export function deduplicateFeatures<
  T extends { name: string; source: FeatureSource; tier: FeatureTier },
>(items: ReadonlyArray<T>): T[] {
  const result: T[] = [];
  const indexByKey = new Map<string, number>();

  for (const item of items) {
    const key = normalizeFeatureName(item.name);
    if (!key) {
      continue;
    }

    const existingIndex = indexByKey.get(key);
    if (existingIndex === undefined) {
      indexByKey.set(key, result.length);
      result.push(item);
      continue;
    }

    const existing = result[existingIndex];
    if (existing && shouldPreferDuplicate(item, existing)) {
      result[existingIndex] = item;
    }
  }

  return result;
}

function toFeatureRecord(row: typeof features.$inferSelect): FeatureRecord {
  const tier: FeatureTier = row.tier === "MVP" ? "MVP" : "Lanjutan";
  const effort: FeatureEffort =
    row.effort === "R" || row.effort === "T" ? row.effort : "S";
  const source: FeatureSource = row.source === "user" ? "user" : "ai";
  return {
    project_id: row.project_id,
    code: row.code,
    name: row.name,
    description: row.description,
    category: row.category,
    tier,
    effort,
    source,
    selected: row.selected,
    locked: row.locked,
    position: row.position,
    created_at: row.created_at,
  };
}

export function listProjectFeatures(
  db: AppDatabase,
  projectId: string
): FeatureRecord[] {
  const rows = db
    .select()
    .from(features)
    .where(eq(features.project_id, projectId))
    .orderBy(asc(features.position), asc(features.code))
    .all();
  return rows.map(toFeatureRecord);
}

export function getDeletedFeatureCodes(
  db: AppDatabase,
  projectId: string
): string[] {
  const raw = getProjectDecision<unknown>(
    db,
    projectId,
    DELETED_FEATURE_CODES_KEY
  );
  const parsed = deletedFeatureCodesSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

function mergeUniqueCodes(
  base: ReadonlyArray<string>,
  extra: ReadonlyArray<string>
): string[] {
  const set = new Set<string>();
  const result: string[] = [];
  for (const code of [...base, ...extra]) {
    const trimmed = code.trim();
    if (!trimmed) {
      continue;
    }
    const upper = trimmed.toUpperCase();
    if (!set.has(upper)) {
      set.add(upper);
      result.push(upper);
    }
  }
  return result;
}

export function recordDeletedFeatureCodes(
  db: AppDatabase,
  projectId: string,
  codes: ReadonlyArray<string>,
  now: Date = new Date()
): string[] {
  const existing = getDeletedFeatureCodes(db, projectId);
  const merged = mergeUniqueCodes(existing, codes);
  upsertProjectDecision(db, projectId, DELETED_FEATURE_CODES_KEY, merged, now);
  return merged;
}

/**
 * Menghapus satu fitur yang belum terkunci dan mencatat kodenya di
 * `decisions.deleted_feature_codes` agar tidak pernah dipakai ulang.
 */
export function deleteProjectFeature(
  db: AppDatabase,
  projectId: string,
  code: string,
  now: Date = new Date()
): boolean {
  return db.transaction(
    (tx) => {
      const deleted = tx
        .delete(features)
        .where(
          and(
            eq(features.project_id, projectId),
            eq(features.code, code),
            eq(features.locked, 0)
          )
        )
        .returning({ code: features.code })
        .get();

      if (!deleted) {
        return false;
      }

      const existingDeleted = getDeletedFeatureCodes(
        tx as unknown as AppDatabase,
        projectId
      );
      const merged = mergeUniqueCodes(existingDeleted, [deleted.code]);
      upsertProjectDecision(
        tx as unknown as AppDatabase,
        projectId,
        DELETED_FEATURE_CODES_KEY,
        merged,
        now
      );
      return true;
    },
    { behavior: "immediate" }
  );
}

/**
 * Mengganti seluruh fitur draf (belum terkunci) dengan hasil pipeline baru.
 * Kode fitur draf lama dipindahkan ke `decisions.deleted_feature_codes` sehingga
 * kode baru selalu berurutan dan tidak pernah memakai ulang kode lama.
 */
export function replaceDraftFeaturesFromPipeline(
  db: AppDatabase,
  projectId: string,
  items: ReadonlyArray<DraftFeatureInput>,
  now: Date = new Date()
): FeatureRecord[] {
  const nowIso = now.toISOString();

  return db.transaction(
    (tx) => {
      const existingRows = tx
        .select({ code: features.code, locked: features.locked })
        .from(features)
        .where(eq(features.project_id, projectId))
        .all();

      const existingCodes = existingRows.map((row) => row.code);
      const unlockedCodes = existingRows
        .filter((row) => row.locked === 0)
        .map((row) => row.code);

      const currentDeleted = getDeletedFeatureCodes(
        tx as unknown as AppDatabase,
        projectId
      );

      const nextCodes = allocateNextFeatureCodes(
        existingCodes,
        currentDeleted,
        items.length
      );

      if (unlockedCodes.length > 0) {
        tx.delete(features)
          .where(
            and(
              eq(features.project_id, projectId),
              inArray(features.code, unlockedCodes),
              eq(features.locked, 0)
            )
          )
          .run();

        const updatedDeleted = mergeUniqueCodes(currentDeleted, unlockedCodes);
        upsertProjectDecision(
          tx as unknown as AppDatabase,
          projectId,
          DELETED_FEATURE_CODES_KEY,
          updatedDeleted,
          now
        );
      }

      const inserted: FeatureRecord[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        const code = nextCodes[i];
        if (!item || !code) {
          continue;
        }
        const defaultSelected = isFeatureDefaultSelected(item);
        const row = tx
          .insert(features)
          .values({
            project_id: projectId,
            code,
            name: item.name,
            description: item.description,
            category: item.category,
            tier: item.tier,
            effort: item.effort,
            source: item.source,
            selected: defaultSelected ? 1 : 0,
            locked: 0,
            position: i + 1,
            created_at: nowIso,
          })
          .returning()
          .get();
        inserted.push(toFeatureRecord(row));
      }

      return inserted;
    },
    { behavior: "immediate" }
  );
}

/**
 * Menyimpan status centang (`selected`) untuk fitur yang belum terkunci
 * sesuai peta `selections`.
 */
export function saveFeatureSelections(
  db: AppDatabase,
  projectId: string,
  selections: Record<string, boolean>
): number {
  const entries = Object.entries(selections);
  if (entries.length === 0) {
    return 0;
  }

  return db.transaction(
    (tx) => {
      let updatedCount = 0;
      for (const [code, checked] of entries) {
        const res = tx
          .update(features)
          .set({ selected: checked ? 1 : 0 })
          .where(
            and(
              eq(features.project_id, projectId),
              eq(features.code, code),
              eq(features.locked, 0)
            )
          )
          .run();
        updatedCount += res.changes;
      }
      return updatedCount;
    },
    { behavior: "immediate" }
  );
}

export interface FeatureDetailUpdateInput {
  code: string;
  name?: string;
  description?: string;
}

export interface AppendUserFeatureInput {
  name: string;
  description: string;
  category: string;
  tier?: FeatureTier;
  effort?: FeatureEffort;
  selected?: boolean;
}

/**
 * Menerapkan pembaruan nama/deskripsi fitur dan penambahan fitur baru (dengan
 * kode `F-xxx` berurutan yang tidak pernah dipakai ulang) secara atomik.
 * Hanya memodifikasi fitur yang belum terkunci (`locked = 0`).
 */
export function applyFeatureRevisions(
  db: AppDatabase,
  projectId: string,
  input: {
    updates: ReadonlyArray<FeatureDetailUpdateInput>;
    additions: ReadonlyArray<AppendUserFeatureInput>;
    now?: Date;
  }
): {
  updated: Array<{
    before: FeatureRecord;
    after: FeatureRecord;
  }>;
  added: FeatureRecord[];
} {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  return db.transaction(
    (tx) => {
      const existingRows = tx
        .select()
        .from(features)
        .where(eq(features.project_id, projectId))
        .orderBy(asc(features.position), asc(features.code))
        .all();

      const rowByCode = new Map<string, FeatureRecord>();
      let maxPosition = 0;
      const existingCodes: string[] = [];

      for (const row of existingRows) {
        const record = toFeatureRecord(row);
        rowByCode.set(record.code.toUpperCase(), record);
        existingCodes.push(record.code);
        if (record.position > maxPosition) {
          maxPosition = record.position;
        }
      }

      const updated: Array<{ before: FeatureRecord; after: FeatureRecord }> = [];
      for (const patch of input.updates) {
        const before = rowByCode.get(patch.code.trim().toUpperCase());
        if (!before || before.locked === 1) {
          continue;
        }
        const nextName =
          typeof patch.name === "string" && patch.name.trim().length > 0
            ? patch.name.trim().slice(0, 60)
            : before.name;
        const nextDescription =
          typeof patch.description === "string" &&
          patch.description.trim().length > 0
            ? patch.description.trim().slice(0, 200)
            : before.description;

        if (nextName === before.name && nextDescription === before.description) {
          continue;
        }

        const updatedRow = tx
          .update(features)
          .set({ name: nextName, description: nextDescription })
          .where(
            and(
              eq(features.project_id, projectId),
              eq(features.code, before.code),
              eq(features.locked, 0)
            )
          )
          .returning()
          .get();

        if (updatedRow) {
          const after = toFeatureRecord(updatedRow);
          rowByCode.set(after.code.toUpperCase(), after);
          updated.push({ before, after });
        }
      }

      const deletedCodes = getDeletedFeatureCodes(
        tx as unknown as AppDatabase,
        projectId
      );
      const nextCodes = allocateNextFeatureCodes(
        existingCodes,
        deletedCodes,
        input.additions.length
      );

      const added: FeatureRecord[] = [];
      for (let i = 0; i < input.additions.length; i += 1) {
        const item = input.additions[i];
        const code = nextCodes[i];
        if (!item || !code) {
          continue;
        }
        maxPosition += 1;
        const row = tx
          .insert(features)
          .values({
            project_id: projectId,
            code,
            name: item.name.trim().slice(0, 60),
            description: item.description.trim().slice(0, 200),
            category: item.category.trim() || "Fitur Tambahan",
            tier: item.tier ?? "MVP",
            effort: item.effort ?? "S",
            source: "user",
            selected: item.selected === false ? 0 : 1,
            locked: 0,
            position: maxPosition,
            created_at: nowIso,
          })
          .returning()
          .get();
        added.push(toFeatureRecord(row));
      }

      return { updated, added };
    },
    { behavior: "immediate" }
  );
}

/**
 * Mengunci seluruh fitur proyek setelah pengguna menekan "Konfirmasi fitur".
 */
export function lockProjectFeatures(
  db: AppDatabase,
  projectId: string
): number {
  const res = db
    .update(features)
    .set({ locked: 1 })
    .where(and(eq(features.project_id, projectId), eq(features.locked, 0)))
    .run();
  return res.changes;
}
