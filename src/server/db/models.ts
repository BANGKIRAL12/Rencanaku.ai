import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { ParsedGatewayModel } from "@/server/ai/models";
import {
  MODEL_LIMITS,
  type CapabilitySource,
  type ModelRecord,
} from "@/types/models";
import type { AppDatabase } from "./client";
import { modelsCache } from "./schema";

const CONTROL_CHARS_PATTERN = /[\u0000-\u001f\u007f]/;

const priceFieldSchema = z
  .number({ error: "Harga harus berupa angka." })
  .finite("Harga harus berupa angka yang valid.")
  .min(
    MODEL_LIMITS.priceMin,
    `Harga minimal ${MODEL_LIMITS.priceMin}.`
  )
  .max(
    MODEL_LIMITS.priceMax,
    `Harga maksimal ${MODEL_LIMITS.priceMax} USD per 1 juta token.`
  )
  .nullable()
  .optional();

export const updateModelSchema = z
  .object({
    supportsImage: z
      .boolean({ error: "Pilihan mendukung gambar harus benar atau salah." })
      .optional(),
    priceIn: priceFieldSchema,
    priceOut: priceFieldSchema,
  })
  .strict();

export type ParsedUpdateModel = z.infer<typeof updateModelSchema>;

interface ModelCacheRow {
  id: string;
  label: string;
  supports_image: number;
  capability_source: string;
  price_in: number | null;
  price_out: number | null;
  available: number;
  fetched_at: string;
}

function toModelRecord(row: ModelCacheRow): ModelRecord {
  const source: CapabilitySource =
    row.capability_source === "manual" ? "manual" : "auto";
  return {
    id: row.id,
    label: row.label,
    supportsImage: row.supports_image === 1,
    capabilitySource: source,
    priceIn: row.price_in,
    priceOut: row.price_out,
    available: row.available === 1,
    fetchedAt: row.fetched_at,
  };
}

export function isSafeModelId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed || trimmed.length > MODEL_LIMITS.idMax) {
    return false;
  }
  if (CONTROL_CHARS_PATTERN.test(id)) {
    return false;
  }
  return true;
}

export function listModels(db: AppDatabase): ModelRecord[] {
  const rows = db
    .select()
    .from(modelsCache)
    .orderBy(desc(modelsCache.available), asc(modelsCache.label), asc(modelsCache.id))
    .all();

  return rows.map(toModelRecord);
}

export function getModelById(db: AppDatabase, id: string): ModelRecord | null {
  const row = db
    .select()
    .from(modelsCache)
    .where(eq(modelsCache.id, id))
    .get();

  return row ? toModelRecord(row) : null;
}

/**
 * Menyelaraskan tabel `models_cache` dengan hasil terbaru dari gateway:
 * - `capability_source = 'manual'` dipertahankan dan mengalahkan deteksi otomatis.
 * - `price_in` dan `price_out` yang sudah disimpan pengguna dipertahankan.
 * - Model lama yang hilang dari gateway tetap tersimpan dengan `available = 0`.
 */
export function syncModelsCache(
  db: AppDatabase,
  fetched: ParsedGatewayModel[],
  now: Date = new Date()
): ModelRecord[] {
  const nowIso = now.toISOString();

  db.transaction(
    (tx) => {
      const existingRows = tx.select().from(modelsCache).all();
      const existingById = new Map<string, ModelCacheRow>();
      for (const row of existingRows) {
        existingById.set(row.id, row);
      }

      const seenIds = new Set<string>();

      for (const item of fetched) {
        seenIds.add(item.id);
        const existing = existingById.get(item.id);
        if (existing) {
          const isManual = existing.capability_source === "manual";
          tx.update(modelsCache)
            .set({
              label: item.label,
              supports_image: isManual
                ? existing.supports_image
                : item.supportsImage
                  ? 1
                  : 0,
              capability_source: isManual ? "manual" : "auto",
              available: 1,
              fetched_at: nowIso,
            })
            .where(eq(modelsCache.id, item.id))
            .run();
        } else {
          tx.insert(modelsCache)
            .values({
              id: item.id,
              label: item.label,
              supports_image: item.supportsImage ? 1 : 0,
              capability_source: "auto",
              price_in: null,
              price_out: null,
              available: 1,
              fetched_at: nowIso,
            })
            .run();
        }
      }

      for (const existing of existingRows) {
        if (!seenIds.has(existing.id) && existing.available !== 0) {
          tx.update(modelsCache)
            .set({ available: 0 })
            .where(eq(modelsCache.id, existing.id))
            .run();
        }
      }
    },
    { behavior: "immediate" }
  );

  return listModels(db);
}

export function updateModel(
  db: AppDatabase,
  id: string,
  input: ParsedUpdateModel
): ModelRecord | null {
  const existing = db
    .select()
    .from(modelsCache)
    .where(eq(modelsCache.id, id))
    .get();

  if (!existing) {
    return null;
  }

  const nextSet: Partial<{
    supports_image: number;
    capability_source: string;
    price_in: number | null;
    price_out: number | null;
  }> = {};

  if (input.supportsImage !== undefined) {
    nextSet.supports_image = input.supportsImage ? 1 : 0;
    nextSet.capability_source = "manual";
  }
  if (input.priceIn !== undefined) {
    nextSet.price_in = input.priceIn;
  }
  if (input.priceOut !== undefined) {
    nextSet.price_out = input.priceOut;
  }

  if (Object.keys(nextSet).length > 0) {
    db.update(modelsCache)
      .set(nextSet)
      .where(eq(modelsCache.id, id))
      .run();
  }

  return getModelById(db, id);
}
