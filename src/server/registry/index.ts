import { fetchNodeLtsReleases, parseNodeLtsReleases, selectRecommendedNodeLts } from "./node-lts";
import { fetchNpmPackageMeta, isValidNpmPackageName, parseNpmRegistryDocument } from "./npm";
import { fetchPypiPackageMeta, isValidPypiPackageName, parsePypiRegistryDocument } from "./pypi";
import type { FetchLike, RegistryClient } from "./types";

export {
  buildNpmInstallCommand,
  evaluateCompatibility,
  isStaleRelease,
  MAX_COMPAT_COMBINATIONS,
  MAX_COMPAT_ITERATIONS,
  resolveStackCompatibility,
  STALE_RELEASE_MONTHS,
} from "./compat";
export { fetchNodeLtsReleases, parseNodeLtsReleases, selectRecommendedNodeLts };
export { fetchNpmPackageMeta, isValidNpmPackageName, parseNpmRegistryDocument };
export { fetchPypiPackageMeta, isValidPypiPackageName, parsePypiRegistryDocument };
export type {
  CompatCandidate,
  CompatIssue,
  CompatIssueKind,
  CompatResolutionResult,
  CompatResolvedPackage,
  FetchLike,
  NodeLtsRelease,
  PackageRegistryMeta,
  PackageVersionMeta,
  RegistryClient,
  RegistryFetchOptions,
  RegistryLookupResult,
} from "./types";

export function createDefaultRegistryClient(options: {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
} = {}): RegistryClient {
  return {
    fetchNpmPackage: (name, version, signal) =>
      fetchNpmPackageMeta(name, version, {
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
        signal,
      }),
    fetchPypiPackage: (name, version, signal) =>
      fetchPypiPackageMeta(name, version, {
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
        signal,
      }),
    fetchNodeLtsReleases: (signal) =>
      fetchNodeLtsReleases({
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
        signal,
      }),
  };
}

let registryClientOverride: RegistryClient | null = null;

export function setRegistryClientOverride(client: RegistryClient | null): void {
  registryClientOverride = client;
}

export function getActiveRegistryClient(): RegistryClient {
  return registryClientOverride ?? createDefaultRegistryClient();
}
