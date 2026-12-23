import { describe, expect, it, vi } from "vitest";
import {
  buildNpmInstallCommand,
  evaluateCompatibility,
  fetchNodeLtsReleases,
  fetchNpmPackageMeta,
  fetchPypiPackageMeta,
  isStaleRelease,
  MAX_COMPAT_COMBINATIONS,
  MAX_COMPAT_ITERATIONS,
  parseNodeLtsReleases,
  parseNpmRegistryDocument,
  parsePypiRegistryDocument,
  resolveStackCompatibility,
  selectRecommendedNodeLts,
  type CompatCandidate,
  type PackageRegistryMeta,
} from "@/server/registry";
import registryFixtures from "../fixtures/registry-fixtures.json";

const FIXED_NOW = new Date("2026-12-23T00:00:00.000Z");

function makeNpmMeta(
  name: string,
  versions: Array<{
    version: string;
    releasedAt?: string;
    deprecated?: string | null;
    enginesNode?: string | null;
    peerDependencies?: Record<string, string>;
  }>
): PackageRegistryMeta {
  const mapped = versions.map((v) => ({
    version: v.version,
    releasedAt: v.releasedAt ?? "2026-11-01T00:00:00.000Z",
    deprecated: v.deprecated ?? null,
    enginesNode: v.enginesNode ?? null,
    peerDependencies: v.peerDependencies ?? {},
  }));
  const primary = mapped[0]!;
  return {
    ecosystem: "npm",
    name,
    latestVersion: primary.version,
    deprecated: primary.deprecated,
    lastReleaseAt: primary.releasedAt,
    enginesNode: primary.enginesNode,
    peerDependencies: primary.peerDependencies,
    versions: mapped,
  };
}

describe("unit registry parsers & fetchers (fixture)", () => {
  it("mem-parse dan mengambil metadata npm, menangani deprecated, 404, nama tidak valid, dan unreachable", async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.endsWith("/next")) {
        return new Response(JSON.stringify(registryFixtures.npm.next), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (target.endsWith("/legacy-deprecated-pkg")) {
        return new Response(
          JSON.stringify(registryFixtures.npm["legacy-deprecated-pkg"]),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (target.endsWith("/tidak-ada")) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response("Server Error", { status: 503 });
    });

    const nextRes = await fetchNpmPackageMeta("next", null, {
      fetchImpl: fetchMock,
    });
    expect(nextRes.status).toBe("ok");
    if (nextRes.status === "ok") {
      expect(nextRes.data.latestVersion).toBe("15.2.0");
      expect(nextRes.data.enginesNode).toBe(">=18.18.0");
      expect(nextRes.data.peerDependencies.react).toBe("^18.2.0 || ^19.0.0");
      expect(nextRes.data.versions.map((v) => v.version)).toEqual([
        "15.2.0",
        "14.2.24",
      ]);
    }

    const depRes = await fetchNpmPackageMeta("legacy-deprecated-pkg", null, {
      fetchImpl: fetchMock,
    });
    expect(depRes.status).toBe("ok");
    if (depRes.status === "ok") {
      expect(depRes.data.deprecated).toContain("zod");
    }

    const missingRes = await fetchNpmPackageMeta("tidak-ada", null, {
      fetchImpl: fetchMock,
    });
    expect(missingRes.status).toBe("not_found");

    const invalidRes = await fetchNpmPackageMeta("../evil/path", null, {
      fetchImpl: fetchMock,
    });
    expect(invalidRes.status).toBe("not_found");
    // Pastikan nama tidak valid tidak memicu panggilan jaringan.
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("evil"),
      expect.anything()
    );

    const downRes = await fetchNpmPackageMeta("gangguan-server", null, {
      fetchImpl: fetchMock,
    });
    expect(downRes.status).toBe("unreachable");
  });

  it("mem-parse dan mengambil metadata PyPI termasuk deteksi paket tidak aktif", async () => {
    const fetchMock = vi.fn(async (url: string | URL) => {
      const target = String(url);
      if (target.includes("/fastapi/json")) {
        return new Response(JSON.stringify(registryFixtures.pypi.fastapi), {
          status: 200,
        });
      }
      if (target.includes("/old-inactive-py/json")) {
        return new Response(
          JSON.stringify(registryFixtures.pypi["old-inactive-py"]),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const fastapi = await fetchPypiPackageMeta("fastapi", null, {
      fetchImpl: fetchMock,
    });
    expect(fastapi.status).toBe("ok");
    if (fastapi.status === "ok") {
      expect(fastapi.data.latestVersion).toBe("0.115.6");
      expect(fastapi.data.deprecated).toBeNull();
      expect(fastapi.data.requiresPython).toBe(">=3.8");
    }

    const inactive = await fetchPypiPackageMeta("old-inactive-py", null, {
      fetchImpl: fetchMock,
    });
    expect(inactive.status).toBe("ok");
    if (inactive.status === "ok") {
      expect(inactive.data.deprecated).toContain("Inactive");
    }

    const missing = await fetchPypiPackageMeta("nonexistent-py-xyz", null, {
      fetchImpl: fetchMock,
    });
    expect(missing.status).toBe("not_found");
  });

  it("mem-parse rilis LTS Node.js dan memilih versi LTS 22", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(registryFixtures.nodeLts), { status: 200 })
    );
    const res = await fetchNodeLtsReleases({ fetchImpl: fetchMock });
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      // v23.7.0 bukan LTS sehingga harus disaring.
      expect(res.data.some((r) => r.version === "23.7.0")).toBe(false);
      const picked = selectRecommendedNodeLts(res.data, 22);
      expect(picked?.version).toBe("22.14.0");
      expect(picked?.ltsName).toBe("Jod");
    }
    expect(parseNodeLtsReleases(null)).toEqual([]);
    expect(parsePypiRegistryDocument("x", null)).toBeNull();
  });
});

describe("unit penyelesai kompatibilitas semver (compat.ts)", () => {
  it("mendeteksi konflik peer react ^19 dengan React 18 dan menawarkan solusi backtracking", () => {
    const reactMeta = parseNpmRegistryDocument("react", registryFixtures.npm.react)!;
    const iconMeta = parseNpmRegistryDocument(
      "lucide-react",
      registryFixtures.npm["lucide-react"]
    )!;

    const candidates: CompatCandidate[] = [
      { name: "react", ecosystem: "npm", meta: reactMeta },
      { name: "lucide-react", ecosystem: "npm", meta: iconMeta },
    ];

    const initialIssues = evaluateCompatibility(
      candidates,
      { react: "18.3.1", "lucide-react": "0.475.0" },
      "22.14.0"
    );
    expect(initialIssues).toHaveLength(1);
    expect(initialIssues[0]?.kind).toBe("peer_dependency");
    expect(initialIssues[0]?.message).toContain("react");
    expect(initialIssues[0]?.message).toContain("^19.0.0");

    const resolution = resolveStackCompatibility(candidates, {
      nodeLtsVersion: "22.14.0",
      now: FIXED_NOW,
    });
    expect(resolution.status).toBe("ok");
    if (resolution.status === "ok") {
      expect(resolution.resolved["react"]?.version).toBe("18.3.1");
      expect(resolution.resolved["lucide-react"]?.version).toBe("0.450.0");
      expect(resolution.resolutions).toHaveLength(1);
      expect(resolution.resolutions[0]).toMatchObject({
        packageName: "lucide-react",
        fromVersion: "0.475.0",
        toVersion: "0.450.0",
      });
      expect(resolution.iterations).toBeLessThanOrEqual(MAX_COMPAT_ITERATIONS);
      expect(resolution.combinationsTried).toBeLessThanOrEqual(
        MAX_COMPAT_COMBINATIONS
      );
    }
  });

  it("menyelesaikan konflik engines.node dengan menurunkan ke versi kompatibel Node LTS", () => {
    const futureMeta = parseNpmRegistryDocument(
      "future-node-pkg",
      registryFixtures.npm["future-node-pkg"]
    )!;
    const resolution = resolveStackCompatibility(
      [{ name: "future-node-pkg", ecosystem: "npm", meta: futureMeta }],
      { nodeLtsVersion: "22.14.0", now: FIXED_NOW }
    );
    expect(resolution.status).toBe("ok");
    if (resolution.status === "ok") {
      expect(resolution.resolved["future-node-pkg"]?.version).toBe("2.0.0");
      expect(resolution.resolutions[0]?.fromVersion).toBe("3.0.0");
    }
  });

  it("membatasi resolver maksimal 3 iterasi dan 50 kombinasi saat konflik tidak terpecahkan", () => {
    const pkgA = makeNpmMeta(
      "pkg-a",
      Array.from({ length: 10 }, (_, idx) => ({
        version: `${10 - idx}.0.0`,
        peerDependencies: { "pkg-b": "^99.0.0" },
      }))
    );
    const pkgB = makeNpmMeta(
      "pkg-b",
      Array.from({ length: 10 }, (_, idx) => ({
        version: `${10 - idx}.0.0`,
        peerDependencies: { "pkg-a": "^99.0.0" },
      }))
    );

    const resolution = resolveStackCompatibility(
      [
        { name: "pkg-a", ecosystem: "npm", meta: pkgA },
        { name: "pkg-b", ecosystem: "npm", meta: pkgB },
      ],
      { nodeLtsVersion: "22.14.0", now: FIXED_NOW }
    );

    expect(resolution.status).toBe("conflict");
    expect(resolution.iterations).toBeLessThanOrEqual(MAX_COMPAT_ITERATIONS);
    expect(resolution.combinationsTried).toBeLessThanOrEqual(
      MAX_COMPAT_COMBINATIONS
    );
    if (resolution.status === "conflict") {
      expect(resolution.conflicts.length).toBeGreaterThan(0);
    }
  });

  it("memberi peringatan untuk paket tanpa rilis lebih dari 12 bulan", () => {
    expect(isStaleRelease("2024-01-15T00:00:00.000Z", FIXED_NOW)).toBe(true);
    expect(isStaleRelease("2026-11-15T00:00:00.000Z", FIXED_NOW)).toBe(false);

    const staleMeta = parseNpmRegistryDocument(
      "stale-lib",
      registryFixtures.npm["stale-lib"]
    )!;
    const resolution = resolveStackCompatibility(
      [{ name: "stale-lib", ecosystem: "npm", meta: staleMeta }],
      { nodeLtsVersion: "22.14.0", now: FIXED_NOW }
    );
    expect(resolution.status).toBe("ok");
    if (resolution.status === "ok") {
      expect(resolution.warnings.length).toBe(1);
      expect(resolution.warnings[0]).toContain("12 bulan");
      expect(resolution.resolved["stale-lib"]?.warnings.length).toBe(1);
    }
  });

  it("membuat perintah npm install -E dengan versi tepat hanya untuk paket npm", () => {
    const cmd = buildNpmInstallCommand([
      { ecosystem: "runtime", name: "Node.js", version: "22.14.0", verified: true },
      { ecosystem: "npm", name: "next", version: "15.2.0", verified: true },
      { ecosystem: "npm", name: "react", version: "18.3.1", verified: true },
      { ecosystem: "pypi", name: "fastapi", version: "0.115.6", verified: true },
      { ecosystem: "lain", name: "SQLite", version: "tidak terverifikasi", verified: false },
    ]);
    expect(cmd).toBe("npm install -E next@15.2.0 react@18.3.1");
  });
});
