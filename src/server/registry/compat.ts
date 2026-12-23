import semver from "semver";
import type { StackCompatResolutionNote, StackConfirmRow } from "@/types/stack";
import type {
  CompatCandidate,
  CompatIssue,
  CompatResolutionResult,
  CompatResolvedPackage,
  PackageVersionMeta,
} from "./types";

export const MAX_COMPAT_ITERATIONS = 3;
export const MAX_COMPAT_COMBINATIONS = 50;
export const STALE_RELEASE_MONTHS = 12;

export function isStaleRelease(
  lastReleaseAt: string | null | undefined,
  now: Date = new Date(),
  maxMonths: number = STALE_RELEASE_MONTHS
): boolean {
  if (!lastReleaseAt) {
    return false;
  }
  const releaseTime = Date.parse(lastReleaseAt);
  if (Number.isNaN(releaseTime)) {
    return false;
  }
  const cutoff = new Date(now.getTime());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - maxMonths);
  return releaseTime < cutoff.getTime();
}

function formatStaleWarning(packageName: string, lastReleaseAt: string): string {
  const datePart = lastReleaseAt.slice(0, 10);
  return `Paket ${packageName} belum memiliki rilis baru lebih dari ${STALE_RELEASE_MONTHS} bulan (rilis terakhir ${datePart}).`;
}

function findVersionMeta(
  candidate: CompatCandidate,
  version: string
): PackageVersionMeta {
  const found = candidate.meta.versions.find((v) => v.version === version);
  if (found) {
    return found;
  }
  return {
    version: candidate.meta.latestVersion,
    releasedAt: candidate.meta.lastReleaseAt,
    deprecated: candidate.meta.deprecated,
    enginesNode: candidate.meta.enginesNode,
    peerDependencies: candidate.meta.peerDependencies,
  };
}

/**
 * Mengecek kecocokan `peerDependencies` antar paket dalam himpunan kandidat
 * dan `engines.node` terhadap versi Node.js LTS terpilih.
 */
export function evaluateCompatibility(
  candidates: ReadonlyArray<CompatCandidate>,
  selectedVersions: Record<string, string>,
  nodeLtsVersion: string | null
): CompatIssue[] {
  const issues: CompatIssue[] = [];
  const normalizedNode = nodeLtsVersion ? semver.valid(nodeLtsVersion) : null;
  const candidateByName = new Map<string, CompatCandidate>();
  for (const c of candidates) {
    candidateByName.set(c.name, c);
  }

  for (const candidate of candidates) {
    const version = selectedVersions[candidate.name];
    if (!version) {
      continue;
    }
    const meta = findVersionMeta(candidate, version);

    if (candidate.ecosystem === "npm" && meta.enginesNode && normalizedNode) {
      const validRange = semver.validRange(meta.enginesNode);
      if (validRange && !semver.satisfies(normalizedNode, validRange)) {
        issues.push({
          kind: "engines_node",
          packageName: candidate.name,
          packageVersion: version,
          targetName: "node",
          targetVersion: normalizedNode,
          requiredRange: meta.enginesNode,
          message: `${candidate.name}@${version} memerlukan Node.js "${meta.enginesNode}", tidak terpenuhi oleh Node.js LTS ${normalizedNode}.`,
        });
      }
    }

    if (candidate.ecosystem === "npm") {
      for (const [peerName, peerRange] of Object.entries(meta.peerDependencies)) {
        const peerCandidate = candidateByName.get(peerName);
        if (!peerCandidate) {
          continue;
        }
        const peerVersion = selectedVersions[peerName];
        if (!peerVersion) {
          continue;
        }
        const validPeerVer = semver.valid(peerVersion);
        const validPeerRange = semver.validRange(peerRange);
        if (
          validPeerVer &&
          validPeerRange &&
          !semver.satisfies(validPeerVer, validPeerRange)
        ) {
          issues.push({
            kind: "peer_dependency",
            packageName: candidate.name,
            packageVersion: version,
            targetName: peerName,
            targetVersion: peerVersion,
            requiredRange: peerRange,
            message: `${candidate.name}@${version} membutuhkan peer ${peerName} "${peerRange}", tetapi kandidat memakai ${peerName}@${peerVersion}.`,
          });
        }
      }
    }
  }

  return issues;
}

function buildResolvedOutput(
  candidates: ReadonlyArray<CompatCandidate>,
  selectedVersions: Record<string, string>,
  initialVersions: Record<string, string>,
  initialIssues: ReadonlyArray<CompatIssue>,
  now: Date,
  iterations: number,
  combinationsTried: number
): CompatResolutionResult {
  const resolved: Record<string, CompatResolvedPackage> = {};
  const resolutions: StackCompatResolutionNote[] = [];
  const warnings: string[] = [];

  for (const candidate of candidates) {
    const version = selectedVersions[candidate.name]!;
    const originalVersion = initialVersions[candidate.name]!;
    const meta = findVersionMeta(candidate, version);
    const pkgWarnings: string[] = [];

    if (isStaleRelease(meta.releasedAt, now)) {
      const msg = formatStaleWarning(candidate.name, meta.releasedAt!);
      pkgWarnings.push(msg);
      warnings.push(msg);
    }

    const resolvedFrom = version !== originalVersion ? originalVersion : null;
    if (resolvedFrom) {
      const related = initialIssues.find(
        (issue) =>
          issue.packageName === candidate.name ||
          issue.targetName === candidate.name
      );
      const reason = related
        ? `Diturunkan dari ${resolvedFrom} ke ${version} untuk menyelesaikan konflik: ${related.message}`
        : `Diturunkan dari ${resolvedFrom} ke ${version} agar kompatibel dengan paket lain.`;
      resolutions.push({
        packageName: candidate.name,
        fromVersion: resolvedFrom,
        toVersion: version,
        reason,
      });
    }

    resolved[candidate.name] = {
      name: candidate.name,
      version,
      originalVersion,
      meta,
      warnings: pkgWarnings,
      resolvedFrom,
    };
  }

  return {
    status: "ok",
    resolved,
    resolutions,
    warnings,
    iterations,
    combinationsTried,
  };
}

/**
 * Menyelesaikan konflik peerDependencies dan engines.node dengan mencoba
 * versi sebelumnya dari paket terkait (maks 3 iterasi, maks 50 kombinasi).
 */
export function resolveStackCompatibility(
  candidates: ReadonlyArray<CompatCandidate>,
  options: {
    nodeLtsVersion?: string | null;
    now?: Date;
    maxIterations?: number;
    maxCombinations?: number;
  } = {}
): CompatResolutionResult {
  const now = options.now ?? new Date();
  const nodeLtsVersion = options.nodeLtsVersion ?? null;
  const maxIterations = Math.min(
    MAX_COMPAT_ITERATIONS,
    Math.max(1, options.maxIterations ?? MAX_COMPAT_ITERATIONS)
  );
  const maxCombinations = Math.min(
    MAX_COMPAT_COMBINATIONS,
    Math.max(1, options.maxCombinations ?? MAX_COMPAT_COMBINATIONS)
  );

  const initialVersions: Record<string, string> = {};
  for (const candidate of candidates) {
    const preferred =
      candidate.preferredVersion &&
      candidate.meta.versions.some((v) => v.version === candidate.preferredVersion)
        ? candidate.preferredVersion
        : candidate.meta.latestVersion;
    initialVersions[candidate.name] = preferred;
  }

  const initialIssues = evaluateCompatibility(
    candidates,
    initialVersions,
    nodeLtsVersion
  );

  if (initialIssues.length === 0) {
    return buildResolvedOutput(
      candidates,
      initialVersions,
      initialVersions,
      initialIssues,
      now,
      0,
      1
    );
  }

  const candidateByName = new Map<string, CompatCandidate>();
  for (const c of candidates) {
    candidateByName.set(c.name, c);
  }

  const visited = new Set<string>();
  const keyOf = (selection: Record<string, string>): string =>
    candidates.map((c) => `${c.name}@${selection[c.name]}`).join("|");

  visited.add(keyOf(initialVersions));
  let combinationsTried = 1;
  let lastIssues = initialIssues;

  let frontier: Array<{
    selection: Record<string, string>;
    issues: CompatIssue[];
  }> = [{ selection: initialVersions, issues: initialIssues }];

  let iterationsCompleted = 0;

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    if (frontier.length === 0 || combinationsTried >= maxCombinations) {
      break;
    }
    iterationsCompleted = iteration;
    const nextFrontier: Array<{
      selection: Record<string, string>;
      issues: CompatIssue[];
    }> = [];

    for (const node of frontier) {
      if (combinationsTried >= maxCombinations) {
        break;
      }

      const involvedNames = new Set<string>();
      for (const issue of node.issues) {
        if (candidateByName.has(issue.packageName)) {
          involvedNames.add(issue.packageName);
        }
        if (candidateByName.has(issue.targetName)) {
          involvedNames.add(issue.targetName);
        }
      }

      // Prioritaskan paket yang memiliki peerDependency terlebih dahulu, lalu target.
      const orderedInvolved = Array.from(involvedNames).sort((a, b) => {
        const aIsOwner = node.issues.some((i) => i.packageName === a);
        const bIsOwner = node.issues.some((i) => i.packageName === b);
        if (aIsOwner !== bIsOwner) {
          return aIsOwner ? -1 : 1;
        }
        return a.localeCompare(b);
      });

      for (const pkgName of orderedInvolved) {
        if (combinationsTried >= maxCombinations) {
          break;
        }
        const candidate = candidateByName.get(pkgName);
        if (!candidate) {
          continue;
        }
        const currentVer = node.selection[pkgName];
        const usableVersions = candidate.meta.versions.filter(
          (v) => v.deprecated === null
        );
        const currentIdx = usableVersions.findIndex((v) => v.version === currentVer);
        const startIdx = currentIdx >= 0 ? currentIdx + 1 : 0;

        for (let idx = startIdx; idx < usableVersions.length; idx += 1) {
          if (combinationsTried >= maxCombinations) {
            break;
          }
          const nextVer = usableVersions[idx]!.version;
          const nextSelection: Record<string, string> = {
            ...node.selection,
            [pkgName]: nextVer,
          };
          const sig = keyOf(nextSelection);
          if (visited.has(sig)) {
            continue;
          }
          visited.add(sig);
          combinationsTried += 1;

          const nextIssues = evaluateCompatibility(
            candidates,
            nextSelection,
            nodeLtsVersion
          );
          if (nextIssues.length === 0) {
            return buildResolvedOutput(
              candidates,
              nextSelection,
              initialVersions,
              initialIssues,
              now,
              iteration,
              combinationsTried
            );
          }

          lastIssues = nextIssues;
          nextFrontier.push({
            selection: nextSelection,
            issues: nextIssues,
          });
        }
      }
    }

    // Utamakan kandidat dengan jumlah konflik lebih sedikit pada iterasi berikutnya.
    nextFrontier.sort((a, b) => a.issues.length - b.issues.length);
    frontier = nextFrontier.slice(0, 12);
  }

  const warnings: string[] = [];
  for (const candidate of candidates) {
    const meta = findVersionMeta(candidate, initialVersions[candidate.name]!);
    if (isStaleRelease(meta.releasedAt, now)) {
      warnings.push(formatStaleWarning(candidate.name, meta.releasedAt!));
    }
  }

  return {
    status: "conflict",
    conflicts: lastIssues,
    iterations: iterationsCompleted,
    combinationsTried,
    warnings,
  };
}

export function buildNpmInstallCommand(
  rows: ReadonlyArray<Pick<StackConfirmRow, "ecosystem" | "name" | "version" | "verified">>
): string {
  const npmSpecs: string[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    if (row.ecosystem !== "npm") {
      continue;
    }
    const cleanName = row.name.trim();
    if (!cleanName || seen.has(cleanName)) {
      continue;
    }
    seen.add(cleanName);
    const validVer = semver.valid(row.version);
    if (row.verified && validVer) {
      npmSpecs.push(`${cleanName}@${validVer}`);
    } else if (validVer) {
      npmSpecs.push(`${cleanName}@${validVer}`);
    } else {
      npmSpecs.push(cleanName);
    }
  }

  if (npmSpecs.length === 0) {
    return "";
  }
  return `npm install -E ${npmSpecs.join(" ")}`;
}
