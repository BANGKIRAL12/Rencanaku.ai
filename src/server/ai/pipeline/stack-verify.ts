import { and, eq } from "drizzle-orm";
import { logger } from "@/lib/logger";
import type { AppDatabase } from "@/server/db/client";
import {
  getProjectDecision,
  upsertProjectDecision,
} from "@/server/db/decisions";
import { listProjectFeatures } from "@/server/db/features";
import {
  getActiveCardMessage,
  insertMessageSequential,
  markCardsSupersededByType,
} from "@/server/db/messages";
import { messages, projects } from "@/server/db/schema";
import { replaceProjectStackItems } from "@/server/db/stack";
import {
  buildNpmInstallCommand,
  getActiveRegistryClient,
  isStaleRelease,
  resolveStackCompatibility,
  selectRecommendedNodeLts,
  STALE_RELEASE_MONTHS,
  type CompatCandidate,
  type PackageRegistryMeta,
  type RegistryClient,
} from "@/server/registry";
import type { FeatureFinalDecision } from "@/types/features";
import { normalizeProjectStage } from "@/types/project";
import {
  parseStackConfirmPayload,
  parseStackConfirmState,
  STACK_ANSWERS_DECISION_KEY,
  STACK_CANDIDATES_DECISION_KEY,
  STACK_FINAL_DECISION_KEY,
  type StackAnswersDecision,
  type StackCompatResolutionNote,
  type StackConfirmPayload,
  type StackConfirmRoute,
  type StackConfirmRow,
  type StackConfirmState,
  type StackEcosystem,
  type StackFinalDecision,
  type StackRegistryStatus,
  type StackReplacedPackageNote,
} from "@/types/stack";
import { buildRoleContext } from "../context";
import { generateStructuredFromGateway } from "../gateway";
import type { RunUsageTotals } from "../runs";
import {
  AiGatewayError,
  isAbortLikeError,
  RunAbortedError,
  stackCandidatesSchema,
  stackPlanSchema,
  type StackCandidates,
} from "../schemas";
import { FEATURES_FINAL_DECISION_KEY } from "./fitur-final";
import { assertValidTransition } from "./state-machine";

export const STACK_CANDIDATES_SYSTEM_MARKER = "[STACK_CANDIDATES]";
export const STACK_PLAN_SYSTEM_MARKER = "[STACK_PLAN]";
export const MAX_REPLACEMENT_ROUNDS = 2;

type CandidateItem = StackCandidates["items"][number];

export interface VerifyStackPipelineOptions {
  db: AppDatabase;
  projectId: string;
  modelId: string;
  userChangeInstruction?: string | null;
  previousPayload?: StackConfirmPayload | null;
  continueUnverified?: boolean;
  originMessageId?: string | null;
  registryClient?: RegistryClient;
  abortSignal?: AbortSignal;
  onProgress?: (progress: { step: number; total: number; label: string }) => void;
  now?: Date;
}

export interface VerifyStackPipelineResult {
  messageId: string;
  supersededCardIds: string[];
  payload: StackConfirmPayload;
  state: StackConfirmState;
  usage: RunUsageTotals;
  reverifiedPackages: string[];
  reusedPackages: string[];
}

function candidateKey(ecosystem: StackEcosystem, name: string): string {
  return `${ecosystem}:${name.trim().toLowerCase()}`;
}

function addUsage(base: RunUsageTotals, next: RunUsageTotals): RunUsageTotals {
  return {
    tokensIn: base.tokensIn + next.tokensIn,
    tokensOut: base.tokensOut + next.tokensOut,
    estimated: base.estimated || next.estimated,
  };
}

function readProjectDescription(db: AppDatabase, projectId: string): string | null {
  const raw = getProjectDecision<unknown>(db, projectId, "description");
  if (typeof raw === "string") {
    return raw.trim() || null;
  }
  if (raw && typeof raw === "object") {
    const rec = raw as Record<string, unknown>;
    if (typeof rec.idea === "string" && rec.idea.trim()) {
      return rec.idea.trim();
    }
    if (typeof rec.text === "string" && rec.text.trim()) {
      return rec.text.trim();
    }
  }
  return null;
}

function buildStackAnswersSummary(db: AppDatabase, projectId: string): string {
  const decision = getProjectDecision<StackAnswersDecision>(
    db,
    projectId,
    STACK_ANSWERS_DECISION_KEY
  );
  if (!decision || decision.items.length === 0) {
    return "(belum ada jawaban wizard stack)";
  }
  return decision.items
    .map((item) => `- ${item.title}: ${item.answerLabel}`)
    .join("\n");
}

function buildFeaturesSummary(db: AppDatabase, projectId: string): string {
  const decision = getProjectDecision<FeatureFinalDecision>(
    db,
    projectId,
    FEATURES_FINAL_DECISION_KEY
  );
  if (decision && Array.isArray(decision.features) && decision.features.length > 0) {
    return decision.features
      .slice(0, 60)
      .map((f) => `- ${f.code} [${f.category}/${f.tier}] ${f.name}: ${f.description}`)
      .join("\n");
  }
  const rows = listProjectFeatures(db, projectId).filter((f) => f.selected === 1);
  if (rows.length === 0) {
    return "(belum ada fitur terkunci)";
  }
  return rows
    .slice(0, 60)
    .map((f) => `- ${f.code} [${f.category}/${f.tier}] ${f.name}: ${f.description}`)
    .join("\n");
}

function buildCandidatesUserPrompt(input: {
  description: string | null;
  featuresSummary: string;
  stackAnswersSummary: string;
  previousPayload?: StackConfirmPayload | null;
  userChangeInstruction?: string | null;
  rejectionFeedback?: string | null;
}): string {
  const sections: string[] = [];

  if (input.description) {
    sections.push(`Deskripsi proyek:\n${input.description}`);
  }
  sections.push(`Fitur terkunci:\n${input.featuresSummary}`);
  sections.push(`Jawaban wizard stack:\n${input.stackAnswersSummary}`);

  if (input.previousPayload && input.previousPayload.rows.length > 0) {
    const prevLines = input.previousPayload.rows.map(
      (r) =>
        `- [${r.ecosystem}] ${r.layer}: ${r.name} (${r.version}) — tujuan: ${r.purpose || r.choice}; alasan: ${r.reason}`
    );
    sections.push(`Daftar paket sebelumnya:\n${prevLines.join("\n")}`);
  }

  if (input.userChangeInstruction && input.userChangeInstruction.trim()) {
    sections.push(
      `Permintaan perubahan pengguna:\n${input.userChangeInstruction.trim()}\nPertahankan nama dan ekosistem paket yang TIDAK diminta diubah agar hanya paket yang berubah yang diverifikasi ulang.`
    );
  }

  if (input.rejectionFeedback && input.rejectionFeedback.trim()) {
    sections.push(
      `Masalah verifikasi registry yang wajib diperbaiki:\n${input.rejectionFeedback.trim()}\nGanti paket yang bermasalah (tidak ditemukan, deprecated, atau konflik tidak terselesaikan) dengan alternatif aktif yang kompatibel. Pertahankan paket lain yang sudah lolos verifikasi.`
    );
  }

  sections.push(
    "Susun daftar kandidat paket dan teknologi (items) dengan layer, name (nama paket persis sesuai registry npm/PyPI), ecosystem (npm | pypi | runtime | lain), purpose, dan reason dalam Bahasa Indonesia."
  );

  return sections.join("\n\n");
}

function buildDefaultRoutes(
  featuresSummary: string,
  rows: ReadonlyArray<StackConfirmRow>
): StackConfirmRoute[] {
  const routes: StackConfirmRoute[] = [
    { path: "/", purpose: "Halaman utama / ringkasan aplikasi" },
  ];
  const lower = `${featuresSummary}\n${rows.map((r) => r.name).join(" ")}`.toLowerCase();
  if (lower.includes("auth") || lower.includes("masuk") || lower.includes("login")) {
    routes.push({ path: "/login", purpose: "Halaman masuk pengguna" });
  }
  if (lower.includes("pengaturan") || lower.includes("setting")) {
    routes.push({ path: "/settings", purpose: "Halaman pengaturan aplikasi" });
  }
  return routes;
}

function deduplicateCandidates(items: ReadonlyArray<CandidateItem>): CandidateItem[] {
  const seen = new Set<string>();
  const result: CandidateItem[] = [];
  for (const item of items) {
    const key = candidateKey(item.ecosystem, item.name);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push({
      ...item,
      layer: item.layer.trim(),
      name: item.name.trim(),
      purpose: item.purpose.trim(),
      reason: item.reason.trim(),
    });
  }
  return result;
}

function buildCachedMetaFromRow(row: StackConfirmRow): PackageRegistryMeta {
  return {
    ecosystem: row.ecosystem === "pypi" ? "pypi" : "npm",
    name: row.name,
    latestVersion: row.version,
    deprecated: null,
    lastReleaseAt: row.lastReleaseAt ?? null,
    enginesNode: row.enginesNode ?? null,
    peerDependencies: row.peerDependencies ?? {},
    versions: [
      {
        version: row.version,
        releasedAt: row.lastReleaseAt ?? null,
        deprecated: null,
        enginesNode: row.enginesNode ?? null,
        peerDependencies: row.peerDependencies ?? {},
      },
    ],
  };
}

function buildStackConfirmSummaryMd(payload: StackConfirmPayload): string {
  const verifiedCount = payload.rows.filter((r) => r.verified).length;
  const unverifiedCount = payload.rows.length - verifiedCount;
  if (payload.registryStatus === "unreachable" && !payload.unverifiedMode) {
    return "Registry paket tidak dapat dijangkau saat verifikasi. Kamu bisa mencoba lagi atau melanjutkan dengan penanda **tidak terverifikasi**.";
  }
  if (unverifiedCount > 0) {
    return `Verifikasi stack selesai: **${verifiedCount} terverifikasi**, **${unverifiedCount} tidak terverifikasi**. Periksa catatan kompatibilitas di bawah sebelum menyetujui.`;
  }
  return `Seluruh **${payload.rows.length} komponen stack** telah diverifikasi ke registry tanpa konflik. Periksa detail lalu klik **Setuju dan lanjut**.`;
}

function detectPackageManager(rows: ReadonlyArray<StackConfirmRow>): string {
  const hasNpm = rows.some((r) => r.ecosystem === "npm");
  const hasPypi = rows.some((r) => r.ecosystem === "pypi");
  if (hasNpm) {
    return "npm";
  }
  if (hasPypi) {
    return "pip";
  }
  return "npm";
}

interface RejectedCandidate {
  item: CandidateItem;
  reason: string;
}

/**
 * Pipeline Arsitek untuk Step S-19:
 * 1) Menyusun `StackCandidates` dari jawaban wizard (atau revisi pengguna).
 * 2) Memverifikasi paket ke registry npm/PyPI & Node LTS (hanya paket berubah bila revisi).
 * 3) Menyelesaikan konflik peerDependencies & engines.node (maks 3 iterasi, 50 kombinasi).
 * 4) Mengembalikan paket deprecated/tidak ditemukan/konflik tak terselesaikan ke AI.
 * 5) Menyimpan kartu `stack_confirm` baru dan menandai kartu lama superseded.
 */
export async function verifyStackPipeline(
  options: VerifyStackPipelineOptions
): Promise<VerifyStackPipelineResult> {
  const { db, projectId, modelId } = options;
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const registryClient = options.registryClient ?? getActiveRegistryClient();
  const previousPayload = options.previousPayload ?? null;
  const continueUnverified = options.continueUnverified === true;

  if (options.abortSignal?.aborted) {
    throw new RunAbortedError("Verifikasi stack dibatalkan.");
  }

  let totalUsage: RunUsageTotals = {
    tokensIn: 0,
    tokensOut: 0,
    estimated: false,
  };

  const description = readProjectDescription(db, projectId);
  const featuresSummary = buildFeaturesSummary(db, projectId);
  const stackAnswersSummary = buildStackAnswersSummary(db, projectId);

  const previousRowsByKey = new Map<string, StackConfirmRow>();
  if (previousPayload) {
    for (const row of previousPayload.rows) {
      previousRowsByKey.set(candidateKey(row.ecosystem, row.name), row);
    }
  }

  const metaCache = new Map<string, PackageRegistryMeta>();
  const reverifiedPackages = new Set<string>();
  const reusedPackages = new Set<string>();
  const replacedPackages: StackReplacedPackageNote[] = [];

  options.onProgress?.({
    step: 1,
    total: 3,
    label: "Menyusun kandidat paket dan teknologi",
  });

  const builtContext = await buildRoleContext({
    db,
    projectId,
    role: "arsitek",
    modelId,
    stage: "verifikasi",
    originMessageId: options.originMessageId ?? null,
    extraSystemInstruction: `${STACK_CANDIDATES_SYSTEM_MARKER} Hasilkan objek StackCandidates dengan daftar paket nyata sesuai registry npm atau PyPI. Gunakan ekosistem "runtime" atau "lain" untuk teknologi di luar npm dan PyPI.`,
    abortSignal: options.abortSignal,
  });

  let candidates: CandidateItem[] = [];
  let rejectedHistory: RejectedCandidate[] = [];
  let finalRows: StackConfirmRow[] = [];
  let resolvedConflicts: StackCompatResolutionNote[] = [];
  let registryWarnings: string[] = [];
  let unreachableRegistries = new Set<string>();
  let nodeLtsVersion: string | null = null;
  let runtimeLabel = previousPayload?.runtime ?? "Node.js 22 LTS";
  let registryLookupCount = 0;
  let unreachableLookupCount = 0;
  let rejectionFeedback: string | null = null;

  try {
    for (let round = 0; round <= MAX_REPLACEMENT_ROUNDS; round += 1) {
      if (options.abortSignal?.aborted) {
        throw new RunAbortedError("Verifikasi stack dibatalkan.");
      }

      if (round > 0) {
        options.onProgress?.({
          step: 2,
          total: 3,
          label: `Meminta pengganti paket bermasalah (putaran ${round})`,
        });
      }

      const prevCandidatesForPrompt = candidates.map((c) => c.name);
      const candidatesRes = await generateStructuredFromGateway({
        db,
        modelId,
        system: builtContext.system,
        messages: [
          {
            role: "user",
            content: buildCandidatesUserPrompt({
              description,
              featuresSummary,
              stackAnswersSummary,
              previousPayload,
              userChangeInstruction: options.userChangeInstruction,
              rejectionFeedback,
            }),
          },
        ],
        schema: stackCandidatesSchema,
        temperature: 0.1,
        abortSignal: options.abortSignal,
      });
      totalUsage = addUsage(totalUsage, candidatesRes.usage);

      const nextCandidates = deduplicateCandidates(candidatesRes.data.items);
      if (round > 0 && rejectedHistory.length > 0) {
        const nextNameSet = new Set(nextCandidates.map((c) => c.name.toLowerCase()));
        for (const rej of rejectedHistory) {
          if (!nextNameSet.has(rej.item.name.toLowerCase())) {
            const replacement = nextCandidates.find(
              (c) =>
                c.layer.toLowerCase() === rej.item.layer.toLowerCase() &&
                !prevCandidatesForPrompt.includes(c.name)
            );
            replacedPackages.push({
              originalName: rej.item.name,
              replacementName: replacement?.name ?? "(dihapus/diganti)",
              reason: rej.reason,
            });
          }
        }
      }
      candidates = nextCandidates;

      options.onProgress?.({
        step: 2,
        total: 3,
        label: "Memverifikasi paket ke registry dan kompatibilitas",
      });

      unreachableRegistries = new Set<string>();
      registryLookupCount = 0;
      unreachableLookupCount = 0;
      registryWarnings = [];
      resolvedConflicts = [];
      const roundRejected: RejectedCandidate[] = [];
      const compatCandidates: CompatCandidate[] = [];
      const pendingNonRegistry = new Map<string, StackConfirmRow>();
      const unreachableRows = new Map<string, StackConfirmRow>();

      const hasNpmCandidate = candidates.some((c) => c.ecosystem === "npm");
      if (hasNpmCandidate && !nodeLtsVersion && !continueUnverified) {
        const nodeRes = await registryClient.fetchNodeLtsReleases(
          options.abortSignal
        );
        if (nodeRes.status === "ok") {
          const picked =
            selectRecommendedNodeLts(nodeRes.data, 22) ??
            selectRecommendedNodeLts(nodeRes.data);
          if (picked) {
            nodeLtsVersion = picked.version;
            runtimeLabel = `Node.js ${picked.version} LTS`;
          }
        } else {
          unreachableRegistries.add("nodejs");
          if (previousPayload?.runtimeVersion) {
            nodeLtsVersion = previousPayload.runtimeVersion;
            runtimeLabel = previousPayload.runtime;
          } else {
            nodeLtsVersion = "22.0.0";
            runtimeLabel = "Node.js 22 LTS (tidak terverifikasi)";
          }
        }
      } else if (previousPayload?.runtimeVersion && !nodeLtsVersion) {
        nodeLtsVersion = previousPayload.runtimeVersion;
        runtimeLabel = previousPayload.runtime;
      }

      for (const item of candidates) {
        const key = candidateKey(item.ecosystem, item.name);

        if (item.ecosystem === "runtime" || item.ecosystem === "lain") {
          const isNodeRuntime =
            item.ecosystem === "runtime" &&
            item.name.toLowerCase().includes("node") &&
            nodeLtsVersion !== null &&
            !unreachableRegistries.has("nodejs");
          if (isNodeRuntime) {
            pendingNonRegistry.set(key, {
              layer: item.layer,
              name: item.name,
              choice: item.name,
              ecosystem: item.ecosystem,
              version: nodeLtsVersion!,
              purpose: item.purpose,
              reason: item.reason,
              verified: true,
              verifiedAt: nowIso,
              status: "verified",
              warnings: [],
            });
          } else {
            pendingNonRegistry.set(key, {
              layer: item.layer,
              name: item.name,
              choice: item.name,
              ecosystem: item.ecosystem,
              version: "tidak terverifikasi",
              purpose: item.purpose,
              reason: item.reason,
              verified: false,
              verifiedAt: null,
              status: "unverified",
              warnings: [
                `${item.name} berada di luar registry npm/PyPI sehingga ditandai tidak terverifikasi.`,
              ],
            });
          }
          continue;
        }

        // Reuse hasil verifikasi paket yang tidak berubah saat revisi prompt box.
        const cachedPrevRow = previousRowsByKey.get(key);
        if (
          options.userChangeInstruction &&
          cachedPrevRow &&
          cachedPrevRow.verified &&
          cachedPrevRow.version &&
          cachedPrevRow.version !== "tidak terverifikasi" &&
          !metaCache.has(key)
        ) {
          reusedPackages.add(item.name);
          const cachedMeta = buildCachedMetaFromRow(cachedPrevRow);
          metaCache.set(key, cachedMeta);
          compatCandidates.push({
            name: item.name,
            ecosystem: item.ecosystem,
            preferredVersion: cachedPrevRow.version,
            meta: cachedMeta,
          });
          continue;
        }

        if (metaCache.has(key)) {
          const cachedMeta = metaCache.get(key)!;
          compatCandidates.push({
            name: item.name,
            ecosystem: item.ecosystem,
            meta: cachedMeta,
          });
          continue;
        }

        if (continueUnverified) {
          unreachableRows.set(key, {
            layer: item.layer,
            name: item.name,
            choice: item.name,
            ecosystem: item.ecosystem,
            version: "tidak terverifikasi",
            purpose: item.purpose,
            reason: item.reason,
            verified: false,
            verifiedAt: null,
            status: "unverified",
            warnings: [
              `Verifikasi registry dilewati; ${item.name} ditandai tidak terverifikasi.`,
            ],
          });
          continue;
        }

        registryLookupCount += 1;
        reverifiedPackages.add(item.name);
        const lookup =
          item.ecosystem === "npm"
            ? await registryClient.fetchNpmPackage(
                item.name,
                null,
                options.abortSignal
              )
            : await registryClient.fetchPypiPackage(
                item.name,
                null,
                options.abortSignal
              );

        if (lookup.status === "not_found") {
          roundRejected.push({
            item,
            reason: `Paket "${item.name}" tidak ditemukan di registry ${item.ecosystem}.`,
          });
          continue;
        }

        if (lookup.status === "unreachable") {
          unreachableLookupCount += 1;
          unreachableRegistries.add(lookup.registry);
          unreachableRows.set(key, {
            layer: item.layer,
            name: item.name,
            choice: item.name,
            ecosystem: item.ecosystem,
            version: "tidak terverifikasi",
            purpose: item.purpose,
            reason: item.reason,
            verified: false,
            verifiedAt: null,
            status: "unreachable",
            warnings: [
              `Registry ${lookup.registry} tidak dapat dijangkau untuk ${item.name}.`,
            ],
          });
          continue;
        }

        if (lookup.data.deprecated) {
          roundRejected.push({
            item,
            reason: `Paket "${item.name}" sudah deprecated: ${lookup.data.deprecated}`,
          });
          continue;
        }

        metaCache.set(key, lookup.data);
        compatCandidates.push({
          name: item.name,
          ecosystem: item.ecosystem,
          meta: lookup.data,
        });
      }

      const compatResult =
        compatCandidates.length > 0
          ? resolveStackCompatibility(compatCandidates, {
              nodeLtsVersion,
              now,
            })
          : {
              status: "ok" as const,
              resolved: {},
              resolutions: [],
              warnings: [],
              iterations: 0,
              combinationsTried: 0,
            };

      const conflictMessages: string[] = [];
      if (compatResult.status === "conflict") {
        for (const conflict of compatResult.conflicts) {
          conflictMessages.push(conflict.message);
        }
      }

      const needsAiReplacement =
        !continueUnverified &&
        (roundRejected.length > 0 || compatResult.status === "conflict") &&
        round < MAX_REPLACEMENT_ROUNDS;

      if (needsAiReplacement) {
        rejectedHistory = roundRejected;
        const lines: string[] = [];
        for (const rej of roundRejected) {
          lines.push(`- ${rej.item.name} (${rej.item.ecosystem}): ${rej.reason}`);
        }
        for (const msg of conflictMessages) {
          lines.push(`- Konflik kompatibilitas tidak terselesaikan: ${msg}`);
        }
        rejectionFeedback = lines.join("\n");
        continue;
      }

      // Susun baris akhir sesuai urutan kandidat.
      resolvedConflicts = compatResult.status === "ok" ? compatResult.resolutions : [];
      registryWarnings = [...compatResult.warnings];
      finalRows = [];

      for (const item of candidates) {
        const key = candidateKey(item.ecosystem, item.name);
        if (pendingNonRegistry.has(key)) {
          finalRows.push(pendingNonRegistry.get(key)!);
          continue;
        }
        if (unreachableRows.has(key)) {
          finalRows.push(unreachableRows.get(key)!);
          continue;
        }
        const rejectedItem = roundRejected.find(
          (r) => candidateKey(r.item.ecosystem, r.item.name) === key
        );
        if (rejectedItem) {
          finalRows.push({
            layer: item.layer,
            name: item.name,
            choice: item.name,
            ecosystem: item.ecosystem,
            version: "tidak terverifikasi",
            purpose: item.purpose,
            reason: item.reason,
            verified: false,
            verifiedAt: null,
            status: "unverified",
            warnings: [rejectedItem.reason],
          });
          registryWarnings.push(rejectedItem.reason);
          continue;
        }

        const cachedPrevRow = previousRowsByKey.get(key);
        const resolvedPkg =
          compatResult.status === "ok"
            ? compatResult.resolved[item.name]
            : undefined;
        const meta = metaCache.get(key);
        const version = resolvedPkg?.version ?? meta?.latestVersion ?? "tidak terverifikasi";
        const pkgWarnings = resolvedPkg
          ? [...resolvedPkg.warnings]
          : meta?.lastReleaseAt && isStaleRelease(meta.lastReleaseAt, now)
            ? [
                `Paket ${item.name} belum memiliki rilis baru lebih dari ${STALE_RELEASE_MONTHS} bulan (rilis terakhir ${meta.lastReleaseAt.slice(0, 10)}).`,
              ]
            : [];
        if (compatResult.status === "conflict") {
          for (const conflict of compatResult.conflicts) {
            if (
              conflict.packageName === item.name ||
              conflict.targetName === item.name
            ) {
              pkgWarnings.push(conflict.message);
            }
          }
        }

        const isReused = reusedPackages.has(item.name) && !reverifiedPackages.has(item.name);
        finalRows.push({
          layer: item.layer,
          name: item.name,
          choice: cachedPrevRow && isReused ? cachedPrevRow.choice : item.name,
          ecosystem: item.ecosystem,
          version,
          purpose: item.purpose,
          reason: item.reason,
          verified: version !== "tidak terverifikasi",
          verifiedAt:
            version !== "tidak terverifikasi"
              ? isReused && cachedPrevRow?.verifiedAt
                ? cachedPrevRow.verifiedAt
                : nowIso
              : null,
          status:
            version === "tidak terverifikasi"
              ? "unverified"
              : pkgWarnings.length > 0
                ? "warning"
                : "verified",
          warnings: pkgWarnings,
          deprecated: false,
          lastReleaseAt:
            resolvedPkg?.meta.releasedAt ?? meta?.lastReleaseAt ?? null,
          enginesNode:
            resolvedPkg?.meta.enginesNode ?? meta?.enginesNode ?? null,
          peerDependencies:
            resolvedPkg?.meta.peerDependencies ?? meta?.peerDependencies,
          ...(resolvedPkg?.resolvedFrom
            ? { resolvedFrom: resolvedPkg.resolvedFrom }
            : {}),
        });
      }

      if (compatResult.status === "conflict") {
        for (const conflict of compatResult.conflicts) {
          registryWarnings.push(`Konflik belum terselesaikan: ${conflict.message}`);
        }
      }
      break;
    }

    if (finalRows.length === 0) {
      throw new AiGatewayError(
        "OUTPUT_INCOMPLETE",
        "Tidak ada komponen stack yang dapat diverifikasi.",
        502
      );
    }

    options.onProgress?.({
      step: 3,
      total: 3,
      label: "Menyusun rencana dan perintah instalasi stack",
    });

    const installCommand = buildNpmInstallCommand(finalRows);
    const packageManager = detectPackageManager(finalRows);
    let routes = buildDefaultRoutes(featuresSummary, finalRows);
    let planNotes: string[] = [];

    // Coba susun rute halaman & catatan ringkas lewat Arsitek (StackPlan),
    // namun pertahankan versi dan perintah instalasi terverifikasi dari registry.
    try {
      const planRes = await generateStructuredFromGateway({
        db,
        modelId,
        system: `${builtContext.system}\n\n${STACK_PLAN_SYSTEM_MARKER} Susun objek StackPlan berisi routes halaman utama aplikasi dan notes ringkas dalam Bahasa Indonesia berdasarkan stack terverifikasi.`,
        messages: [
          {
            role: "user",
            content: [
              `Fitur terkunci:\n${featuresSummary}`,
              `Komponen stack terverifikasi:\n${finalRows.map((r) => `- ${r.layer}: ${r.name}@${r.version} (${r.ecosystem})`).join("\n")}`,
              `Runtime: ${runtimeLabel}`,
              `Perintah instalasi: ${installCommand || "(tidak ada paket npm)"}`,
            ].join("\n\n"),
          },
        ],
        schema: stackPlanSchema,
        temperature: 0.1,
        abortSignal: options.abortSignal,
      });
      totalUsage = addUsage(totalUsage, planRes.usage);
      if (planRes.data.routes.length > 0) {
        routes = planRes.data.routes;
      }
      planNotes = planRes.data.notes.filter((n) => n.trim().length > 0);
    } catch (planError) {
      if (isAbortLikeError(planError)) {
        throw planError;
      }
      logger.warn("Gagal menyusun StackPlan tambahan; memakai rute default", {
        projectId,
        error: planError,
      });
    }

    const notes: string[] = [];
    for (const r of resolvedConflicts) {
      notes.push(
        `Konflik diselesaikan untuk ${r.packageName}: ${r.fromVersion} -> ${r.toVersion}. ${r.reason}`
      );
    }
    for (const rep of replacedPackages) {
      notes.push(
        `Paket ${rep.originalName} diganti dengan ${rep.replacementName} (${rep.reason})`
      );
    }
    for (const w of registryWarnings) {
      if (!notes.includes(w)) {
        notes.push(w);
      }
    }
    for (const row of finalRows) {
      if (row.status === "unverified") {
        for (const w of row.warnings) {
          if (!notes.includes(w)) {
            notes.push(w);
          }
        }
      }
    }
    if (unreachableRegistries.size > 0 && !continueUnverified) {
      notes.unshift(
        `Registry tidak dapat dijangkau (${Array.from(unreachableRegistries).join(", ")}). Pilih Coba lagi atau Lanjut tanpa verifikasi.`
      );
    }
    for (const pn of planNotes) {
      if (!notes.includes(pn)) {
        notes.push(pn);
      }
    }

    const registryStatus: StackRegistryStatus =
      unreachableRegistries.size === 0
        ? "ok"
        : registryLookupCount > 0 && unreachableLookupCount >= registryLookupCount
          ? "unreachable"
          : "partial";

    const payload: StackConfirmPayload = {
      runtime: runtimeLabel,
      runtimeVersion: nodeLtsVersion,
      packageManager,
      rows: finalRows,
      routes,
      installCommand,
      notes,
      registryStatus,
      ...(unreachableRegistries.size > 0
        ? { unreachableRegistries: Array.from(unreachableRegistries) }
        : {}),
      ...(resolvedConflicts.length > 0 ? { resolvedConflicts } : {}),
      ...(replacedPackages.length > 0 ? { replacedPackages } : {}),
      ...(continueUnverified ? { unverifiedMode: true } : {}),
      instruction: options.userChangeInstruction?.trim() || null,
    };

    const state: StackConfirmState = {
      approved: false,
      ...(continueUnverified ? { continueUnverified: true } : {}),
    };

    upsertProjectDecision(
      db,
      projectId,
      STACK_CANDIDATES_DECISION_KEY,
      { items: candidates, updatedAt: nowIso },
      now
    );

    const supersededCardIds = markCardsSupersededByType(
      db,
      projectId,
      "stack_confirm"
    );

    const cardMessage = insertMessageSequential(db, {
      projectId,
      role: "assistant",
      kind: "card",
      cardType: "stack_confirm",
      contentMd: buildStackConfirmSummaryMd(payload),
      payloadJson: JSON.stringify(payload),
      stateJson: JSON.stringify(state),
      modelId,
      now,
    });

    return {
      messageId: cardMessage.id,
      supersededCardIds,
      payload,
      state,
      usage: totalUsage,
      reverifiedPackages: Array.from(reverifiedPackages),
      reusedPackages: Array.from(reusedPackages),
    };
  } catch (error) {
    if (isAbortLikeError(error)) {
      throw new RunAbortedError("Verifikasi stack dibatalkan.");
    }
    logger.warn("Pipeline verifikasi stack gagal", { projectId, error });
    throw error;
  }
}

/**
 * Menandai kartu stack_confirm aktif agar lanjut dengan penanda "tidak terverifikasi"
 * ketika registry tidak dapat dijangkau.
 */
export function markStackConfirmContinueUnverified(
  db: AppDatabase,
  projectId: string
): { messageId: string; payload: StackConfirmPayload; state: StackConfirmState } {
  const activeCard = getActiveCardMessage(db, projectId, "stack_confirm");
  if (!activeCard) {
    throw new AiGatewayError(
      "CONFLICT",
      "Belum ada kartu verifikasi stack aktif.",
      409
    );
  }
  const payload = parseStackConfirmPayload(activeCard.payload_json);
  if (!payload) {
    throw new AiGatewayError(
      "CONFLICT",
      "Isi kartu verifikasi stack tidak valid.",
      409
    );
  }
  const state = parseStackConfirmState(activeCard.state_json);
  if (state.approved) {
    throw new AiGatewayError(
      "CONFLICT",
      "Stack sudah disetujui sebelumnya.",
      409
    );
  }

  const nextRows: StackConfirmRow[] = payload.rows.map((row) =>
    row.status === "unreachable"
      ? {
          ...row,
          version: "tidak terverifikasi",
          verified: false,
          verifiedAt: null,
          status: "unverified",
          warnings: [
            ...row.warnings.filter((w) => !w.includes("tidak dapat dijangkau")),
            `${row.name} dilanjutkan dengan penanda tidak terverifikasi karena registry tidak terjangkau.`,
          ],
        }
      : row
  );

  const noteMsg =
    "Dilanjutkan tanpa verifikasi registry; paket yang belum terjangkau ditandai tidak terverifikasi.";
  const nextPayload: StackConfirmPayload = {
    ...payload,
    rows: nextRows,
    installCommand: buildNpmInstallCommand(nextRows),
    unverifiedMode: true,
    notes: payload.notes.includes(noteMsg)
      ? payload.notes
      : [noteMsg, ...payload.notes],
  };

  const nextState: StackConfirmState = {
    ...state,
    continueUnverified: true,
  };

  db.update(messages)
    .set({
      payload_json: JSON.stringify(nextPayload),
      state_json: JSON.stringify(nextState),
      content_md: buildStackConfirmSummaryMd(nextPayload),
    })
    .where(
      and(eq(messages.project_id, projectId), eq(messages.id, activeCard.id))
    )
    .run();

  return {
    messageId: activeCard.id,
    payload: nextPayload,
    state: nextState,
  };
}

export interface ApproveStackResult {
  messageId: string;
  confirmationText: string;
  decision: StackFinalDecision;
  stage: "style";
}

/**
 * Menyimpan `stack_items` (beserta `verified` dan `verified_at`), menyimpan
 * `decisions.stack_final`, mengunci kartu `stack_confirm`, dan memindahkan
 * tahap proyek dari `verifikasi` ke `style` secara atomik.
 */
export function approveStack(
  db: AppDatabase,
  projectId: string,
  input: {
    allowUnverified?: boolean;
    modelId?: string | null;
    now?: Date;
  } = {}
): ApproveStackResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const activeCard = getActiveCardMessage(db, projectId, "stack_confirm");
  if (!activeCard) {
    throw new AiGatewayError(
      "CONFLICT",
      "Belum ada kartu konfirmasi stack aktif untuk disetujui.",
      409
    );
  }
  if (activeCard.superseded === 1) {
    throw new AiGatewayError(
      "CONFLICT",
      "Kartu konfirmasi stack ini sudah digantikan.",
      409
    );
  }

  const payload = parseStackConfirmPayload(activeCard.payload_json);
  if (!payload || payload.rows.length === 0) {
    throw new AiGatewayError(
      "CONFLICT",
      "Data kartu konfirmasi stack tidak valid.",
      409
    );
  }

  const existingState = parseStackConfirmState(activeCard.state_json);
  if (existingState.approved) {
    throw new AiGatewayError(
      "CONFLICT",
      "Stack sudah disetujui sebelumnya.",
      409
    );
  }

  const hasUnreachableRows = payload.rows.some((r) => r.status === "unreachable");
  const canProceedUnverified =
    input.allowUnverified === true ||
    existingState.continueUnverified === true ||
    payload.unverifiedMode === true;
  if (hasUnreachableRows && !canProceedUnverified) {
    throw new AiGatewayError(
      "CONFLICT",
      "Registry belum terjangkau. Pilih Coba lagi atau Lanjut tanpa verifikasi terlebih dahulu.",
      409
    );
  }

  assertValidTransition("verifikasi", "style", true);

  const decision = db.transaction(
    (tx) => {
      const txDb = tx as unknown as AppDatabase;
      const projectRow = tx
        .select({ id: projects.id, stage: projects.stage })
        .from(projects)
        .where(eq(projects.id, projectId))
        .get();

      if (!projectRow) {
        throw new AiGatewayError("NOT_FOUND", "Proyek tidak ditemukan.", 404);
      }

      const currentStage = normalizeProjectStage(projectRow.stage);
      if (currentStage !== "verifikasi") {
        throw new AiGatewayError(
          "CONFLICT",
          `Tahap proyek sudah berubah menjadi "${currentStage}".`,
          409
        );
      }

      const savedItems = replaceProjectStackItems(
        txDb,
        projectId,
        payload.rows,
        { allowUnverified: input.allowUnverified === true && hasUnreachableRows }
      );
      const verifiedCount = savedItems.filter((item) => item.verified === 1).length;
      const unverifiedCount = savedItems.length - verifiedCount;

      const nextDecision: StackFinalDecision = {
        sourceMessageId: activeCard.id,
        runtime: payload.runtime,
        runtimeVersion: payload.runtimeVersion,
        packageManager: payload.packageManager,
        installCommand: payload.installCommand,
        routes: payload.routes,
        itemCount: savedItems.length,
        verifiedCount,
        unverifiedCount,
        approvedAt: nowIso,
      };

      upsertProjectDecision(
        txDb,
        projectId,
        STACK_FINAL_DECISION_KEY,
        nextDecision,
        now
      );

      const finalState: StackConfirmState = {
        ...existingState,
        approved: true,
        approvedAt: nowIso,
      };

      tx.update(messages)
        .set({ state_json: JSON.stringify(finalState) })
        .where(
          and(eq(messages.project_id, projectId), eq(messages.id, activeCard.id))
        )
        .run();

      const updatedProject = tx
        .update(projects)
        .set({ stage: "style", updated_at: nowIso })
        .where(
          and(eq(projects.id, projectId), eq(projects.stage, "verifikasi"))
        )
        .run();

      if (updatedProject.changes === 0) {
        throw new AiGatewayError(
          "CONFLICT",
          "Gagal memindahkan tahap proyek ke Style.",
          409
        );
      }

      return nextDecision;
    },
    { behavior: "immediate" }
  );

  const confirmationText = [
    `Stack disetujui (${decision.itemCount} komponen: ${decision.verifiedCount} terverifikasi, ${decision.unverifiedCount} tidak terverifikasi). Tahap proyek berpindah ke **Style**.`,
    ...(decision.installCommand
      ? ["", `\`\`\`bash\n${decision.installCommand}\n\`\`\``]
      : []),
  ].join("\n");

  const confirmMessage = insertMessageSequential(db, {
    projectId,
    role: "assistant",
    kind: "text",
    contentMd: confirmationText,
    modelId: input.modelId ?? null,
    now,
  });

  return {
    messageId: confirmMessage.id,
    confirmationText,
    decision,
    stage: "style",
  };
}
