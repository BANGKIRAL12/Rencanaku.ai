import semver from "semver";
import type {
  PackageRegistryMeta,
  PackageVersionMeta,
  RegistryFetchOptions,
  RegistryLookupResult,
} from "./types";

const PYPI_ORIGIN = "https://pypi.org";
const DEFAULT_TIMEOUT_MS = 5000;
const MAX_STORED_VERSIONS = 12;

// Nama distribusi PEP 503.
const PYPI_PACKAGE_NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$/;

export function isValidPypiPackageName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 214) {
    return false;
  }
  if (trimmed.includes("..")) {
    return false;
  }
  return PYPI_PACKAGE_NAME_RE.test(trimmed);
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

function detectPypiDeprecation(info: Record<string, unknown>): string | null {
  if (info.yanked === true) {
    const reason =
      typeof info.yanked_reason === "string" && info.yanked_reason.trim()
        ? info.yanked_reason.trim()
        : "Rilis paket ditandai yanked di PyPI.";
    return reason;
  }
  if (Array.isArray(info.classifiers)) {
    const inactive = info.classifiers.some(
      (c) =>
        typeof c === "string" &&
        c.toLowerCase().includes("development status :: 7 - inactive")
    );
    if (inactive) {
      return "Paket ditandai tidak aktif (Development Status :: 7 - Inactive) di PyPI.";
    }
  }
  return null;
}

function extractReleaseDate(releaseFiles: unknown): string | null {
  if (!Array.isArray(releaseFiles)) {
    return null;
  }
  let latest: string | null = null;
  for (const file of releaseFiles) {
    if (!file || typeof file !== "object") {
      continue;
    }
    const rec = file as Record<string, unknown>;
    const dateStr =
      typeof rec.upload_time_iso_8601 === "string"
        ? rec.upload_time_iso_8601
        : typeof rec.upload_time === "string"
          ? rec.upload_time
          : null;
    if (dateStr && (!latest || dateStr > latest)) {
      latest = dateStr;
    }
  }
  return latest;
}

export function parsePypiRegistryDocument(
  name: string,
  doc: unknown,
  requestedVersion?: string | null
): PackageRegistryMeta | null {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return null;
  }
  const rec = doc as Record<string, unknown>;
  const info =
    rec.info && typeof rec.info === "object" && !Array.isArray(rec.info)
      ? (rec.info as Record<string, unknown>)
      : null;
  if (!info) {
    return null;
  }

  const latestRaw =
    typeof info.version === "string" && info.version.trim()
      ? info.version.trim()
      : null;
  if (!latestRaw) {
    return null;
  }

  const releases =
    rec.releases && typeof rec.releases === "object" && !Array.isArray(rec.releases)
      ? (rec.releases as Record<string, unknown>)
      : {};

  const deprecatedReason = detectPypiDeprecation(info);
  const requiresPython =
    typeof info.requires_python === "string" && info.requires_python.trim()
      ? info.requires_python.trim()
      : null;

  const versions: PackageVersionMeta[] = [];
  for (const [ver, files] of Object.entries(releases)) {
    if (!Array.isArray(files) || files.length === 0) {
      continue;
    }
    const allYanked = files.every(
      (f) => f && typeof f === "object" && (f as Record<string, unknown>).yanked === true
    );
    versions.push({
      version: ver,
      releasedAt: extractReleaseDate(files),
      deprecated: allYanked ? "Seluruh berkas rilis versi ini yanked." : null,
      enginesNode: null,
      peerDependencies: {},
    });
  }

  versions.sort((a, b) => {
    const aDate = a.releasedAt ?? "";
    const bDate = b.releasedAt ?? "";
    if (aDate && bDate && aDate !== bDate) {
      return aDate > bDate ? -1 : 1;
    }
    const aSem = semver.coerce(a.version);
    const bSem = semver.coerce(b.version);
    if (aSem && bSem) {
      return semver.rcompare(aSem, bSem);
    }
    return b.version.localeCompare(a.version);
  });

  const targetVer =
    requestedVersion && versions.some((v) => v.version === requestedVersion)
      ? requestedVersion
      : latestRaw;
  const primaryFromReleases = versions.find((v) => v.version === targetVer);
  const primary: PackageVersionMeta = primaryFromReleases
    ? {
        ...primaryFromReleases,
        deprecated: primaryFromReleases.deprecated ?? deprecatedReason,
      }
    : {
        version: targetVer,
        releasedAt: extractReleaseDate(releases[targetVer]),
        deprecated: deprecatedReason,
        enginesNode: null,
        peerDependencies: {},
      };

  const orderedVersions = [
    primary,
    ...versions
      .filter((v) => v.version !== primary.version && v.deprecated === null)
      .slice(0, MAX_STORED_VERSIONS - 1),
  ];

  return {
    ecosystem: "pypi",
    name: typeof info.name === "string" && info.name.trim() ? info.name.trim() : name.trim(),
    latestVersion: primary.version,
    deprecated: primary.deprecated,
    lastReleaseAt: primary.releasedAt,
    enginesNode: null,
    peerDependencies: {},
    requiresPython,
    versions: orderedVersions,
  };
}

/**
 * Mengambil metadata paket dari PyPI JSON API.
 * Hanya nama paket (dan versi opsional) yang dikirim ke PyPI.
 */
export async function fetchPypiPackageMeta(
  name: string,
  version?: string | null,
  options: RegistryFetchOptions = {}
): Promise<RegistryLookupResult<PackageRegistryMeta>> {
  const trimmedName = name.trim();
  if (!isValidPypiPackageName(trimmedName)) {
    return { status: "not_found", name: trimmedName };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const url = `${PYPI_ORIGIN}/pypi/${encodeURIComponent(trimmedName)}/json`;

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
        registry: "pypi",
        error: `Registry PyPI mengembalikan HTTP ${response.status}.`,
      };
    }

    const doc = (await response.json()) as unknown;
    const parsed = parsePypiRegistryDocument(trimmedName, doc, version);
    if (!parsed) {
      return { status: "not_found", name: trimmedName };
    }
    return { status: "ok", data: parsed };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Registry PyPI tidak dapat dijangkau.";
    return { status: "unreachable", registry: "pypi", error: message };
  }
}
