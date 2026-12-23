import type { StackCompatResolutionNote, StackEcosystem } from "@/types/stack";

export interface PackageVersionMeta {
  version: string;
  releasedAt: string | null;
  deprecated: string | null;
  enginesNode: string | null;
  peerDependencies: Record<string, string>;
}

export interface PackageRegistryMeta {
  ecosystem: Extract<StackEcosystem, "npm" | "pypi">;
  name: string;
  latestVersion: string;
  deprecated: string | null;
  lastReleaseAt: string | null;
  enginesNode: string | null;
  peerDependencies: Record<string, string>;
  requiresPython?: string | null;
  /** Versi stabil terbaru hingga versi sebelumnya (urut menurun berdasarkan semver/rilis). */
  versions: PackageVersionMeta[];
}

export type RegistryLookupResult<T> =
  | { status: "ok"; data: T }
  | { status: "not_found"; name: string }
  | { status: "unreachable"; registry: "npm" | "pypi" | "nodejs"; error: string };

export interface NodeLtsRelease {
  version: string;
  ltsName: string;
  date: string | null;
  security: boolean;
}

export type CompatIssueKind = "peer_dependency" | "engines_node";

export interface CompatIssue {
  kind: CompatIssueKind;
  packageName: string;
  packageVersion: string;
  targetName: string;
  targetVersion: string;
  requiredRange: string;
  message: string;
}

export interface CompatCandidate {
  name: string;
  ecosystem: StackEcosystem;
  preferredVersion?: string | null;
  meta: PackageRegistryMeta;
}

export interface CompatResolvedPackage {
  name: string;
  version: string;
  originalVersion: string;
  meta: PackageVersionMeta;
  warnings: string[];
  resolvedFrom: string | null;
}

export type CompatResolutionResult =
  | {
      status: "ok";
      resolved: Record<string, CompatResolvedPackage>;
      resolutions: StackCompatResolutionNote[];
      warnings: string[];
      iterations: number;
      combinationsTried: number;
    }
  | {
      status: "conflict";
      conflicts: CompatIssue[];
      iterations: number;
      combinationsTried: number;
      warnings: string[];
    };

export interface RegistryClient {
  fetchNpmPackage(
    name: string,
    version?: string | null,
    signal?: AbortSignal
  ): Promise<RegistryLookupResult<PackageRegistryMeta>>;
  fetchPypiPackage(
    name: string,
    version?: string | null,
    signal?: AbortSignal
  ): Promise<RegistryLookupResult<PackageRegistryMeta>>;
  fetchNodeLtsReleases(
    signal?: AbortSignal
  ): Promise<RegistryLookupResult<NodeLtsRelease[]>>;
}

export type FetchLike = (
  input: string | URL,
  init?: RequestInit
) => Promise<Response>;

export interface RegistryFetchOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  signal?: AbortSignal;
}
