import semver from "semver";
import type {
  PackageRegistryMeta,
  PackageVersionMeta,
  RegistryFetchOptions,
  RegistryLookupResult,
} from "./types";

const NPM_REGISTRY_ORIGIN = "https://registry.npmjs.org";
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_STORED_VERSIONS = 12;

// Hanya izinkan nama paket npm valid (termasuk scoped @scope/pkg) tanpa path traversal.
const NPM_PACKAGE_NAME_RE =
  /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/i;

export function isValidNpmPackageName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 214) {
    return false;
  }
  if (trimmed.includes("..") || trimmed.includes("\\")) {
    return false;
  }
  return NPM_PACKAGE_NAME_RE.test(trimmed);
}

function normalizeStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === "string" && k.trim() && typeof v === "string" && v.trim()) {
      out[k.trim()] = v.trim();
    }
  }
  return out;
}

function extractEnginesNode(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const nodeRange = (raw as Record<string, unknown>).node;
  return typeof nodeRange === "string" && nodeRange.trim()
    ? nodeRange.trim()
    : null;
}

function extractDeprecated(raw: unknown): string | null {
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim();
  }
  if (raw === true) {
    return "Paket ini ditandai deprecated oleh pemelihara.";
  }
  return null;
}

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

function encodeNpmPackageName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.startsWith("@")) {
    const slashIdx = trimmed.indexOf("/");
    const scope = trimmed.slice(0, slashIdx);
    const pkg = trimmed.slice(slashIdx + 1);
    return `${encodeURIComponent(scope)}%2F${encodeURIComponent(pkg)}`;
  }
  return encodeURIComponent(trimmed);
}

export function parseNpmRegistryDocument(
  name: string,
  doc: unknown,
  requestedVersion?: string | null
): PackageRegistryMeta | null {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return null;
  }
  const rec = doc as Record<string, unknown>;
  const versionsMap =
    rec.versions && typeof rec.versions === "object" && !Array.isArray(rec.versions)
      ? (rec.versions as Record<string, unknown>)
      : null;
  if (!versionsMap) {
    return null;
  }

  const timeMap =
    rec.time && typeof rec.time === "object" && !Array.isArray(rec.time)
      ? (rec.time as Record<string, unknown>)
      : {};
  const distTags =
    rec["dist-tags"] &&
    typeof rec["dist-tags"] === "object" &&
    !Array.isArray(rec["dist-tags"])
      ? (rec["dist-tags"] as Record<string, unknown>)
      : {};

  const parsedVersions: PackageVersionMeta[] = [];
  for (const [ver, rawMeta] of Object.entries(versionsMap)) {
    const validVer = semver.valid(ver);
    if (!validVer || !rawMeta || typeof rawMeta !== "object") {
      continue;
    }
    const metaRec = rawMeta as Record<string, unknown>;
    const rawTime = timeMap[ver] ?? timeMap[validVer];
    parsedVersions.push({
      version: validVer,
      releasedAt: typeof rawTime === "string" ? rawTime : null,
      deprecated: extractDeprecated(metaRec.deprecated),
      enginesNode: extractEnginesNode(metaRec.engines),
      peerDependencies: normalizeStringRecord(metaRec.peerDependencies),
    });
  }

  if (parsedVersions.length === 0) {
    return null;
  }

  const stableVersions = parsedVersions
    .filter((item) => semver.prerelease(item.version) === null)
    .sort((a, b) => semver.rcompare(a.version, b.version));
  const sortedAll =
    stableVersions.length > 0
      ? stableVersions
      : [...parsedVersions].sort((a, b) => semver.rcompare(a.version, b.version));

  const latestTag =
    typeof distTags.latest === "string" ? semver.valid(distTags.latest) : null;
  const preferredTag =
    requestedVersion && typeof requestedVersion === "string"
      ? semver.valid(requestedVersion)
      : null;

  const primaryVersion =
    (preferredTag && sortedAll.find((v) => v.version === preferredTag)) ||
    (latestTag && sortedAll.find((v) => v.version === latestTag)) ||
    sortedAll[0]!;

  // Pertahankan versi utama di indeks 0, diikuti hingga MAX_STORED_VERSIONS versi lain.
  const orderedVersions: PackageVersionMeta[] = [
    primaryVersion,
    ...sortedAll
      .filter((v) => v.version !== primaryVersion.version)
      .slice(0, MAX_STORED_VERSIONS - 1),
  ];

  // Bila seluruh versi utama atau dokumen paket deprecated, teruskan pesannya.
  const docModified =
    typeof timeMap.modified === "string" ? timeMap.modified : null;

  return {
    ecosystem: "npm",
    name: typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : name.trim(),
    latestVersion: primaryVersion.version,
    deprecated: primaryVersion.deprecated,
    lastReleaseAt: primaryVersion.releasedAt ?? docModified,
    enginesNode: primaryVersion.enginesNode,
    peerDependencies: primaryVersion.peerDependencies,
    versions: orderedVersions,
  };
}

/**
 * Mengambil metadata paket dari registry npm.
 * Hanya nama paket (dan versi opsional) yang dikirim ke registry.
 */
export async function fetchNpmPackageMeta(
  name: string,
  version?: string | null,
  options: RegistryFetchOptions = {}
): Promise<RegistryLookupResult<PackageRegistryMeta>> {
  const trimmedName = name.trim();
  if (!isValidNpmPackageName(trimmedName)) {
    return { status: "not_found", name: trimmedName };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const safeVersion =
    version && semver.valid(version) ? semver.valid(version) : null;
  const url = `${NPM_REGISTRY_ORIGIN}/${encodeNpmPackageName(trimmedName)}`;

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: createTimeoutSignal(timeoutMs, options.signal),
    });

    if (response.status === 404) {
      return { status: "not_found", name: trimmedName };
    }
    if (!response.ok) {
      return {
        status: "unreachable",
        registry: "npm",
        error: `Registry npm mengembalikan HTTP ${response.status}.`,
      };
    }

    const doc = (await response.json()) as unknown;
    const parsed = parseNpmRegistryDocument(trimmedName, doc, safeVersion);
    if (!parsed) {
      return { status: "not_found", name: trimmedName };
    }
    return { status: "ok", data: parsed };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Registry npm tidak dapat dijangkau.";
    return { status: "unreachable", registry: "npm", error: message };
  }
}
