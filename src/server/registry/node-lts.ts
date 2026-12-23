import semver from "semver";
import type {
  NodeLtsRelease,
  RegistryFetchOptions,
  RegistryLookupResult,
} from "./types";

const NODE_DIST_INDEX_URL = "https://nodejs.org/dist/index.json";
const DEFAULT_TIMEOUT_MS = 5000;

function createTimeoutSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!externalSignal) {
    return timeoutSignal;
  }
  return AbortSignal.any([timeoutSignal, externalSignal]);
}

export function parseNodeLtsReleases(doc: unknown): NodeLtsRelease[] {
  if (!Array.isArray(doc)) {
    return [];
  }
  const releases: NodeLtsRelease[] = [];
  for (const item of doc) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.lts !== "string" || !rec.lts.trim()) {
      continue;
    }
    if (typeof rec.version !== "string") {
      continue;
    }
    const cleanVer = semver.valid(rec.version);
    if (!cleanVer) {
      continue;
    }
    releases.push({
      version: cleanVer,
      ltsName: rec.lts.trim(),
      date: typeof rec.date === "string" ? rec.date : null,
      security: rec.security === true,
    });
  }
  return releases.sort((a, b) => semver.rcompare(a.version, b.version));
}

export function selectRecommendedNodeLts(
  releases: ReadonlyArray<NodeLtsRelease>,
  preferredMajor?: number
): NodeLtsRelease | null {
  if (releases.length === 0) {
    return null;
  }
  if (preferredMajor !== undefined) {
    const match = releases.find(
      (r) => semver.major(r.version) === preferredMajor
    );
    if (match) {
      return match;
    }
  }
  return releases[0] ?? null;
}

/**
 * Mengambil daftar rilis LTS Node.js dari nodejs.org/dist/index.json.
 */
export async function fetchNodeLtsReleases(
  options: RegistryFetchOptions = {}
): Promise<RegistryLookupResult<NodeLtsRelease[]>> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  try {
    const response = await fetchImpl(NODE_DIST_INDEX_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: createTimeoutSignal(timeoutMs, options.signal),
    });
    if (!response.ok) {
      return {
        status: "unreachable",
        registry: "nodejs",
        error: `nodejs.org mengembalikan HTTP ${response.status}.`,
      };
    }
    const doc = (await response.json()) as unknown;
    const releases = parseNodeLtsReleases(doc);
    if (releases.length === 0) {
      return {
        status: "unreachable",
        registry: "nodejs",
        error: "Daftar rilis LTS Node.js kosong atau tidak valid.",
      };
    }
    return { status: "ok", data: releases };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "nodejs.org tidak dapat dijangkau.";
    return { status: "unreachable", registry: "nodejs", error: message };
  }
}
