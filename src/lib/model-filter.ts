import type { ModelRecord } from "@/types/models";

/**
 * Menyaring daftar model secara cepat (tanpa fuzzy scoring berat) agar
 * pencarian pada 200-500+ model selalu selesai jauh di bawah 100 ms.
 * Urutan prioritas:
 * 1. Model tersedia lebih dulu daripada yang tidak tersedia.
 * 2. Awalan ID atau label cocok.
 * 3. Substring label atau ID cocok.
 */
export function filterModels(
  models: ReadonlyArray<ModelRecord>,
  query: string
): ModelRecord[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [...models];
  }

  const prefixAvailable: ModelRecord[] = [];
  const matchAvailable: ModelRecord[] = [];
  const prefixUnavailable: ModelRecord[] = [];
  const matchUnavailable: ModelRecord[] = [];

  for (let i = 0; i < models.length; i += 1) {
    const model = models[i];
    if (!model) {
      continue;
    }

    const labelLower = model.label.toLowerCase();
    const idLower = model.id.toLowerCase();

    const isPrefix =
      labelLower.startsWith(normalized) || idLower.startsWith(normalized);
    const isMatch =
      isPrefix ||
      labelLower.includes(normalized) ||
      idLower.includes(normalized);

    if (!isMatch) {
      continue;
    }

    if (model.available) {
      if (isPrefix) {
        prefixAvailable.push(model);
      } else {
        matchAvailable.push(model);
      }
    } else if (isPrefix) {
      prefixUnavailable.push(model);
    } else {
      matchUnavailable.push(model);
    }
  }

  return [
    ...prefixAvailable,
    ...matchAvailable,
    ...prefixUnavailable,
    ...matchUnavailable,
  ];
}

export function resolveActiveModelId(
  models: ReadonlyArray<ModelRecord>,
  preferredIds: ReadonlyArray<string | null | undefined>
): string | null {
  for (const candidate of preferredIds) {
    if (!candidate) {
      continue;
    }
    const found = models.find(
      (model) => model.id === candidate && model.available
    );
    if (found) {
      return found.id;
    }
  }

  const firstAvailable = models.find((model) => model.available);
  return firstAvailable?.id ?? null;
}
