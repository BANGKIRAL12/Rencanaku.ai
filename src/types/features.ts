export type FeatureTier = "MVP" | "Lanjutan";
export type FeatureEffort = "R" | "S" | "T";
export type FeatureSource = "user" | "ai";
export type FeatureScale = "kecil" | "sedang" | "besar";

export const FEATURE_MIN_TOTAL = 20;
export const FEATURE_MAX_TOTAL = 150;
export const FEATURE_MAX_BATCH_SIZE = 25;
export const FEATURE_NAME_MAX_LENGTH = 60;
export const FEATURE_DESCRIPTION_MAX_LENGTH = 200;
export const FEATURE_EXTRA_MAX_LENGTH = 200;
export const FEATURE_NOTE_MAX_LENGTH = 5000;
export const FEATURE_STATE_DEBOUNCE_MS = 600;
export const FEATURE_STATE_MAX_RETRIES = 3;

export const FEATURE_SCALE_TARGETS: Record<
  FeatureScale,
  { min: number; max: number; label: string }
> = {
  kecil: { min: 20, max: 40, label: "Kecil" },
  sedang: { min: 40, max: 90, label: "Sedang" },
  besar: { min: 90, max: 150, label: "Besar" },
};

export interface FeatureRecord {
  project_id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  tier: FeatureTier;
  effort: FeatureEffort;
  source: FeatureSource;
  selected: number;
  locked: number;
  position: number;
  created_at: string;
}

export interface FeatureCardItem {
  code: string;
  name: string;
  description: string;
  category: string;
  tier: FeatureTier;
  effort: FeatureEffort;
  source: FeatureSource;
  defaultSelected: boolean;
}

export interface FeatureCardPayload {
  scale: FeatureScale;
  categories: string[];
  features: FeatureCardItem[];
  totalCount: number;
  instruction?: string | null;
}

export interface FeatureCardExtraItem {
  id?: string;
  text: string;
  checked: boolean;
}

export interface FeatureCardState {
  selections: Record<string, boolean>;
  extras: FeatureCardExtraItem[];
  note: string;
  submitted?: boolean;
  submittedAt?: string;
}

export function isFeatureDefaultSelected(item: {
  tier: FeatureTier;
  source: FeatureSource;
}): boolean {
  return item.tier === "MVP" || item.source === "user";
}

export function buildDefaultFeatureCardState(
  payload: FeatureCardPayload
): FeatureCardState {
  const selections: Record<string, boolean> = {};
  for (const item of payload.features) {
    selections[item.code] =
      typeof item.defaultSelected === "boolean"
        ? item.defaultSelected
        : isFeatureDefaultSelected(item);
  }
  return {
    selections,
    extras: [],
    note: "",
    submitted: false,
  };
}

export function countSelectedFeatureState(
  payload: FeatureCardPayload,
  state: FeatureCardState
): number {
  let count = 0;
  for (const item of payload.features) {
    if (state.selections[item.code] === true) {
      count += 1;
    }
  }
  for (const extra of state.extras) {
    if (extra.checked && extra.text.trim().length > 0) {
      count += 1;
    }
  }
  return count;
}

function isFeatureTier(value: unknown): value is FeatureTier {
  return value === "MVP" || value === "Lanjutan";
}

function isFeatureEffort(value: unknown): value is FeatureEffort {
  return value === "R" || value === "S" || value === "T";
}

function isFeatureSource(value: unknown): value is FeatureSource {
  return value === "user" || value === "ai";
}

function isFeatureScale(value: unknown): value is FeatureScale {
  return value === "kecil" || value === "sedang" || value === "besar";
}

export function parseFeatureCardPayload(
  raw: string | null | undefined
): FeatureCardPayload | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.features)) {
    return null;
  }

  const features: FeatureCardItem[] = [];
  const categorySet = new Set<string>();

  for (const entry of rec.features) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const item = entry as Record<string, unknown>;
    if (
      typeof item.code !== "string" ||
      typeof item.name !== "string" ||
      typeof item.description !== "string" ||
      typeof item.category !== "string" ||
      !isFeatureTier(item.tier) ||
      !isFeatureEffort(item.effort) ||
      !isFeatureSource(item.source)
    ) {
      continue;
    }
    const defaultSelected =
      typeof item.defaultSelected === "boolean"
        ? item.defaultSelected
        : isFeatureDefaultSelected({ tier: item.tier, source: item.source });
    features.push({
      code: item.code,
      name: item.name,
      description: item.description,
      category: item.category,
      tier: item.tier,
      effort: item.effort,
      source: item.source,
      defaultSelected,
    });
    categorySet.add(item.category);
  }

  if (features.length === 0) {
    return null;
  }

  const categories: string[] = [];
  if (Array.isArray(rec.categories)) {
    for (const cat of rec.categories) {
      if (typeof cat === "string" && categorySet.has(cat) && !categories.includes(cat)) {
        categories.push(cat);
      }
    }
  }
  for (const cat of categorySet) {
    if (!categories.includes(cat)) {
      categories.push(cat);
    }
  }

  return {
    scale: isFeatureScale(rec.scale) ? rec.scale : "sedang",
    categories,
    features,
    totalCount: features.length,
    instruction:
      typeof rec.instruction === "string" ? rec.instruction : null,
  };
}

export function parseFeatureCardState(
  raw: string | null | undefined,
  payload: FeatureCardPayload
): FeatureCardState {
  const defaults = buildDefaultFeatureCardState(payload);
  if (!raw) {
    return defaults;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return defaults;
  }
  if (!parsed || typeof parsed !== "object") {
    return defaults;
  }
  const rec = parsed as Record<string, unknown>;

  const selections: Record<string, boolean> = { ...defaults.selections };
  if (rec.selections && typeof rec.selections === "object") {
    const rawSel = rec.selections as Record<string, unknown>;
    for (const item of payload.features) {
      if (typeof rawSel[item.code] === "boolean") {
        selections[item.code] = rawSel[item.code] as boolean;
      }
    }
  }

  const extras: FeatureCardExtraItem[] = [];
  if (Array.isArray(rec.extras)) {
    for (const entry of rec.extras) {
      if (!entry || typeof entry !== "object") {
        continue;
      }
      const ex = entry as Record<string, unknown>;
      if (typeof ex.text !== "string") {
        continue;
      }
      extras.push({
        ...(typeof ex.id === "string" ? { id: ex.id } : {}),
        text: ex.text.slice(0, FEATURE_EXTRA_MAX_LENGTH),
        checked: typeof ex.checked === "boolean" ? ex.checked : false,
      });
    }
  }

  const note =
    typeof rec.note === "string"
      ? rec.note.slice(0, FEATURE_NOTE_MAX_LENGTH)
      : "";

  return {
    selections,
    extras,
    note,
    submitted: rec.submitted === true,
    ...(typeof rec.submittedAt === "string"
      ? { submittedAt: rec.submittedAt }
      : {}),
  };
}

export function groupFeaturesByCategory(
  payload: FeatureCardPayload
): Array<{ category: string; items: FeatureCardItem[] }> {
  const map = new Map<string, FeatureCardItem[]>();
  for (const cat of payload.categories) {
    map.set(cat, []);
  }
  for (const item of payload.features) {
    const list = map.get(item.category) ?? [];
    list.push(item);
    map.set(item.category, list);
  }
  const groups: Array<{ category: string; items: FeatureCardItem[] }> = [];
  for (const [category, items] of map.entries()) {
    if (items.length > 0) {
      groups.push({ category, items });
    }
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Step S-17: Konfirmasi fitur final (PRD FR-21)
// ---------------------------------------------------------------------------

export interface FeatureFinalItem {
  code: string;
  name: string;
  description: string;
  category: string;
  tier: FeatureTier;
  effort: FeatureEffort;
  source: FeatureSource;
}

export type FeatureFinalChange =
  | {
      kind: "updated";
      code: string;
      name: string;
      previousName?: string;
      description: string;
      previousDescription?: string;
      summary: string;
    }
  | {
      kind: "added";
      code: string;
      name: string;
      category: string;
      summary: string;
    };

export interface FeatureFinalPayload {
  categories: string[];
  features: FeatureFinalItem[];
  totalSelected: number;
  changes: FeatureFinalChange[];
  note?: string | null;
  summaryNote?: string | null;
}

export interface FeatureFinalState {
  confirmed: boolean;
  confirmedAt?: string;
}

export interface FeatureFinalDecision {
  sourceMessageId: string;
  categories: string[];
  totalSelected: number;
  features: FeatureFinalItem[];
  changes: FeatureFinalChange[];
  summaryNote: string | null;
  confirmedAt: string;
}

export const FEATURE_CODE_REFERENCE_PATTERN = /\bF-(\d+)\b/gi;

/**
 * Mengekstrak semua rujukan kode fitur (`F-001`, `F-7`, `F-999`) dari teks
 * catatan pengguna dan menormalkannya menjadi format kanonis `F-001`.
 */
export function extractFeatureCodeReferences(text: string): string[] {
  if (!text) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  const regex = new RegExp(FEATURE_CODE_REFERENCE_PATTERN.source, "gi");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const numStr = match[1];
    if (!numStr) {
      continue;
    }
    const num = Number.parseInt(numStr, 10);
    if (!Number.isSafeInteger(num) || num <= 0) {
      continue;
    }
    const canonical = `F-${String(num).padStart(3, "0")}`;
    if (!seen.has(canonical)) {
      seen.add(canonical);
      result.push(canonical);
    }
  }
  return result;
}

/**
 * Mengembalikan daftar kode fitur yang dirujuk di teks tetapi tidak ada
 * di himpunan kode proyek yang valid.
 */
export function findUnknownFeatureCodes(
  text: string,
  validCodes: ReadonlyArray<string>
): string[] {
  const validSet = new Set<string>();
  for (const code of validCodes) {
    const match = /^F-(\d+)$/i.exec(code.trim());
    if (match && match[1]) {
      const num = Number.parseInt(match[1], 10);
      if (Number.isSafeInteger(num) && num > 0) {
        validSet.add(`F-${String(num).padStart(3, "0")}`);
      }
    } else if (code.trim()) {
      validSet.add(code.trim().toUpperCase());
    }
  }

  return extractFeatureCodeReferences(text).filter((code) => !validSet.has(code));
}

export function normalizeFeatureCodeRef(code: string): string {
  const trimmed = code.trim();
  const match = /^F-(\d+)$/i.exec(trimmed);
  if (match && match[1]) {
    const num = Number.parseInt(match[1], 10);
    if (Number.isSafeInteger(num) && num > 0) {
      return `F-${String(num).padStart(3, "0")}`;
    }
  }
  return trimmed.toUpperCase();
}

export function parseFeatureFinalPayload(
  raw: string | null | undefined
): FeatureFinalPayload | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.features)) {
    return null;
  }

  const features: FeatureFinalItem[] = [];
  const categorySet = new Set<string>();
  for (const entry of rec.features) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const item = entry as Record<string, unknown>;
    if (
      typeof item.code !== "string" ||
      typeof item.name !== "string" ||
      typeof item.description !== "string" ||
      typeof item.category !== "string" ||
      !isFeatureTier(item.tier) ||
      !isFeatureEffort(item.effort) ||
      !isFeatureSource(item.source)
    ) {
      continue;
    }
    features.push({
      code: item.code,
      name: item.name,
      description: item.description,
      category: item.category,
      tier: item.tier,
      effort: item.effort,
      source: item.source,
    });
    categorySet.add(item.category);
  }

  if (features.length === 0) {
    return null;
  }

  const categories: string[] = [];
  if (Array.isArray(rec.categories)) {
    for (const cat of rec.categories) {
      if (typeof cat === "string" && categorySet.has(cat) && !categories.includes(cat)) {
        categories.push(cat);
      }
    }
  }
  for (const cat of categorySet) {
    if (!categories.includes(cat)) {
      categories.push(cat);
    }
  }

  const changes: FeatureFinalChange[] = [];
  if (Array.isArray(rec.changes)) {
    for (const entry of rec.changes) {
      if (!entry || typeof entry !== "object") {
        continue;
      }
      const ch = entry as Record<string, unknown>;
      if (
        ch.kind === "updated" &&
        typeof ch.code === "string" &&
        typeof ch.name === "string" &&
        typeof ch.description === "string" &&
        typeof ch.summary === "string"
      ) {
        changes.push({
          kind: "updated",
          code: ch.code,
          name: ch.name,
          ...(typeof ch.previousName === "string"
            ? { previousName: ch.previousName }
            : {}),
          description: ch.description,
          ...(typeof ch.previousDescription === "string"
            ? { previousDescription: ch.previousDescription }
            : {}),
          summary: ch.summary,
        });
      } else if (
        ch.kind === "added" &&
        typeof ch.code === "string" &&
        typeof ch.name === "string" &&
        typeof ch.category === "string" &&
        typeof ch.summary === "string"
      ) {
        changes.push({
          kind: "added",
          code: ch.code,
          name: ch.name,
          category: ch.category,
          summary: ch.summary,
        });
      }
    }
  }

  return {
    categories,
    features,
    totalSelected: features.length,
    changes,
    note: typeof rec.note === "string" ? rec.note : null,
    summaryNote: typeof rec.summaryNote === "string" ? rec.summaryNote : null,
  };
}

export function parseFeatureFinalState(
  raw: string | null | undefined
): FeatureFinalState {
  if (!raw) {
    return { confirmed: false };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object") {
      const rec = parsed as Record<string, unknown>;
      return {
        confirmed: rec.confirmed === true,
        ...(typeof rec.confirmedAt === "string"
          ? { confirmedAt: rec.confirmedAt }
          : {}),
      };
    }
  } catch {
    // Abaikan state rusak.
  }
  return { confirmed: false };
}

export function groupFinalFeaturesByCategory(
  payload: FeatureFinalPayload
): Array<{ category: string; items: FeatureFinalItem[] }> {
  const map = new Map<string, FeatureFinalItem[]>();
  for (const cat of payload.categories) {
    map.set(cat, []);
  }
  for (const item of payload.features) {
    const list = map.get(item.category) ?? [];
    list.push(item);
    map.set(item.category, list);
  }
  const groups: Array<{ category: string; items: FeatureFinalItem[] }> = [];
  for (const [category, items] of map.entries()) {
    if (items.length > 0) {
      groups.push({ category, items });
    }
  }
  return groups;
}
