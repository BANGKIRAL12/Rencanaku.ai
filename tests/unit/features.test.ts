import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clampFeatureCount,
  detectProjectScaleFromText,
} from "@/server/ai/pipeline/fitur";
import { closeDb, getDb } from "@/server/db/client";
import {
  allocateNextFeatureCodes,
  applyFeatureRevisions,
  deduplicateFeatures,
  formatFeatureCode,
  listProjectFeatures,
  lockProjectFeatures,
  normalizeFeatureName,
  parseFeatureCodeNumber,
  recordDeletedFeatureCodes,
  replaceDraftFeaturesFromPipeline,
  type DraftFeatureInput,
} from "@/server/db/features";
import { createProject } from "@/server/db/projects";
import {
  buildDefaultFeatureCardState,
  countSelectedFeatureState,
  extractFeatureCodeReferences,
  findUnknownFeatureCodes,
  groupFinalFeaturesByCategory,
  isFeatureDefaultSelected,
  parseFeatureCardPayload,
  parseFeatureCardState,
  parseFeatureFinalPayload,
  parseFeatureFinalState,
  type FeatureCardPayload,
  type FeatureFinalPayload,
} from "@/types/features";

function makeDraft(
  overrides: Partial<DraftFeatureInput> & { name: string }
): DraftFeatureInput {
  return {
    description: `Deskripsi untuk ${overrides.name}`,
    category: "Fitur Inti",
    tier: "MVP",
    effort: "S",
    source: "ai",
    ...overrides,
  };
}

describe("pengalokasi kode fitur", () => {
  it("mem-parse dan memformat kode F-001 secara konsisten", () => {
    expect(parseFeatureCodeNumber("F-001")).toBe(1);
    expect(parseFeatureCodeNumber("F-042")).toBe(42);
    expect(parseFeatureCodeNumber("f-120")).toBe(120);
    expect(parseFeatureCodeNumber("F-1005")).toBe(1005);
    expect(parseFeatureCodeNumber("X-001")).toBeNull();
    expect(parseFeatureCodeNumber("F-0")).toBeNull();
    expect(parseFeatureCodeNumber("bukan-kode")).toBeNull();

    expect(formatFeatureCode(1)).toBe("F-001");
    expect(formatFeatureCode(99)).toBe("F-099");
    expect(formatFeatureCode(150)).toBe("F-150");
    expect(formatFeatureCode(1005)).toBe("F-1005");
  });

  it("mengalokasikan kode berurutan mulai dari F-001 saat proyek kosong", () => {
    expect(allocateNextFeatureCodes([], [], 4)).toEqual([
      "F-001",
      "F-002",
      "F-003",
      "F-004",
    ]);
    expect(allocateNextFeatureCodes([], [], 0)).toEqual([]);
  });

  it("tidak pernah memakai ulang kode yang sudah dihapus atau ada celah", () => {
    expect(
      allocateNextFeatureCodes(["F-001", "F-005"], ["F-002", "F-009"], 3)
    ).toEqual(["F-010", "F-011", "F-012"]);

    // Bahkan bila seluruh fitur aktif dihapus, nomor tetap lanjut di atas kode terhapus
    expect(
      allocateNextFeatureCodes([], ["F-001", "F-025", "F-012"], 2)
    ).toEqual(["F-026", "F-027"]);
  });

  it("mengabaikan kode tidak valid saat menghitung nomor maksimum", () => {
    expect(
      allocateNextFeatureCodes(["F-003", "INVALID"], ["F-007", "BAD"], 2)
    ).toEqual(["F-008", "F-009"]);
  });
});

describe("deduplikasi dan normalisasi nama fitur", () => {
  it("menormalkan huruf besar, tanda baca, diakritik, dan spasi berlebih", () => {
    expect(normalizeFeatureName("  Login & Masuk (Email)!  ")).toBe(
      "login masuk email"
    );
    expect(normalizeFeatureName("Otèntikasi   Pengguna")).toBe(
      "otentikasi pengguna"
    );
  });

  it("menghapus duplikat nama ternormalisasi dan memprioritaskan sumber user lalu MVP", () => {
    const items: DraftFeatureInput[] = [
      makeDraft({
        name: "Filter Laporan!",
        source: "ai",
        tier: "Lanjutan",
        description: "Versi AI Lanjutan",
      }),
      makeDraft({
        name: "filter   laporan",
        source: "ai",
        tier: "MVP",
        description: "Versi AI MVP",
      }),
      makeDraft({
        name: "Filter Laporan?",
        source: "user",
        tier: "Lanjutan",
        description: "Versi User",
      }),
      makeDraft({
        name: "Notifikasi Email",
        source: "ai",
        tier: "Lanjutan",
        description: "AI Lanjutan",
      }),
      makeDraft({
        name: "notifikasi-email",
        source: "ai",
        tier: "MVP",
        description: "AI MVP",
      }),
      makeDraft({
        name: "   ",
        source: "ai",
        tier: "MVP",
      }),
    ];

    const result = deduplicateFeatures(items);
    expect(result).toHaveLength(2);
    expect(result[0]?.description).toBe("Versi User");
    expect(result[1]?.description).toBe("AI MVP");
  });
});

describe("deteksi skala dan pembatasan jumlah fitur", () => {
  it("mendeteksi skala dari teks analisis atau panjang deskripsi", () => {
    expect(detectProjectScaleFromText("Perkiraan skala: Kecil")).toBe("kecil");
    expect(detectProjectScaleFromText("Perkiraan skala: Sedang")).toBe("sedang");
    expect(detectProjectScaleFromText("Perkiraan skala: Besar")).toBe("besar");
    expect(detectProjectScaleFromText("Platform multi-tenant enterprise")).toBe(
      "besar"
    );
    expect(detectProjectScaleFromText("Aplikasi catatan harian simpel")).toBe(
      "kecil"
    );
  });

  it("memangkas fitur di atas batas sambil mempertahankan fitur user dan MVP", () => {
    const items: DraftFeatureInput[] = [];
    for (let i = 1; i <= 25; i += 1) {
      items.push(
        makeDraft({
          name: `Lanjutan AI ${i}`,
          source: "ai",
          tier: "Lanjutan",
        })
      );
    }
    for (let i = 1; i <= 10; i += 1) {
      items.push(
        makeDraft({
          name: `MVP AI ${i}`,
          source: "ai",
          tier: "MVP",
        })
      );
    }
    for (let i = 1; i <= 5; i += 1) {
      items.push(
        makeDraft({
          name: `Permintaan User ${i}`,
          source: "user",
          tier: "Lanjutan",
        })
      );
    }

    const clamped = clampFeatureCount(items, 20);
    expect(clamped).toHaveLength(20);
    expect(clamped.filter((f) => f.source === "user")).toHaveLength(5);
    expect(clamped.filter((f) => f.tier === "MVP")).toHaveLength(10);
    expect(clamped.filter((f) => f.source === "ai" && f.tier === "Lanjutan")).toHaveLength(5);
  });
});

describe("helper keadaan kartu fitur (default, hitung, parser)", () => {
  const payload: FeatureCardPayload = {
    scale: "kecil",
    categories: ["Inti", "Ekstra"],
    totalCount: 3,
    features: [
      {
        code: "F-001",
        name: "Login",
        description: "Masuk akun",
        category: "Inti",
        tier: "MVP",
        effort: "R",
        source: "ai",
        defaultSelected: true,
      },
      {
        code: "F-002",
        name: "Mode Gelap",
        description: "Tema gelap",
        category: "Inti",
        tier: "Lanjutan",
        effort: "R",
        source: "user",
        defaultSelected: true,
      },
      {
        code: "F-003",
        name: "Ekspor PDF",
        description: "Unduh laporan",
        category: "Ekstra",
        tier: "Lanjutan",
        effort: "S",
        source: "ai",
        defaultSelected: false,
      },
    ],
  };

  it("mencentang MVP dan sumber user secara default, tidak mencentang Lanjutan AI", () => {
    expect(isFeatureDefaultSelected({ tier: "MVP", source: "ai" })).toBe(true);
    expect(isFeatureDefaultSelected({ tier: "Lanjutan", source: "user" })).toBe(
      true
    );
    expect(isFeatureDefaultSelected({ tier: "Lanjutan", source: "ai" })).toBe(
      false
    );

    const defaults = buildDefaultFeatureCardState(payload);
    expect(defaults.selections).toEqual({
      "F-001": true,
      "F-002": true,
      "F-003": false,
    });
    expect(countSelectedFeatureState(payload, defaults)).toBe(2);
  });

  it("menghitung fitur tambahan tercentang yang tidak kosong saja", () => {
    const state = {
      selections: { "F-001": true, "F-002": false, "F-003": false },
      extras: [
        { text: "Fitur baru satu", checked: true },
        { text: "   ", checked: true },
        { text: "Tidak dipilih", checked: false },
      ],
      note: "",
    };
    expect(countSelectedFeatureState(payload, state)).toBe(2);
  });

  it("mem-parse payload dan state secara aman dengan fallback default", () => {
    expect(parseFeatureCardPayload(null)).toBeNull();
    expect(parseFeatureCardPayload("{rusak")).toBeNull();

    const parsedPayload = parseFeatureCardPayload(JSON.stringify(payload));
    expect(parsedPayload?.totalCount).toBe(3);

    const restored = parseFeatureCardState(
      JSON.stringify({
        selections: { "F-001": false, "F-003": true },
        extras: [{ id: "e1", text: "Sinkronisasi kalender", checked: true }],
        note: "Ubah F-001",
        submitted: false,
      }),
      payload
    );
    expect(restored.selections).toEqual({
      "F-001": false,
      "F-002": true,
      "F-003": true,
    });
    expect(restored.extras).toHaveLength(1);
    expect(restored.note).toBe("Ubah F-001");

    const fallback = parseFeatureCardState("invalid-json", payload);
    expect(fallback.selections["F-001"]).toBe(true);
    expect(fallback.selections["F-003"]).toBe(false);
  });
});

describe("Step S-17: rujukan kode, parser fitur final, revisi, dan penguncian", () => {
  it("mengekstrak rujukan kode fitur dan mendeteksi kode yang tidak ada", () => {
    expect(
      extractFeatureCodeReferences("Ubah F-1, f-007, F-999 dan juga F-007 lagi.")
    ).toEqual(["F-001", "F-007", "F-999"]);

    expect(
      findUnknownFeatureCodes("Perbaiki F-001 dan F-999 serta F-42", [
        "F-001",
        "F-002",
      ])
    ).toEqual(["F-999", "F-042"]);

    expect(
      findUnknownFeatureCodes("Ringkas F-1 dan F-2", ["F-001", "F-002"])
    ).toEqual([]);
  });

  it("mem-parse payload & state kartu fitur_final secara aman dan mengelompokkan kategori", () => {
    const finalPayload: FeatureFinalPayload = {
      categories: ["Inti", "Ekstra"],
      totalSelected: 2,
      features: [
        {
          code: "F-001",
          name: "Login",
          description: "Masuk email",
          category: "Inti",
          tier: "MVP",
          effort: "R",
          source: "ai",
        },
        {
          code: "F-021",
          name: "Integrasi WA",
          description: "Kirim pengingat via WhatsApp",
          category: "Ekstra",
          tier: "MVP",
          effort: "S",
          source: "user",
        },
      ],
      changes: [
        {
          kind: "updated",
          code: "F-001",
          name: "Login",
          description: "Masuk email",
          summary: "Deskripsi diperbarui.",
        },
        {
          kind: "added",
          code: "F-021",
          name: "Integrasi WA",
          category: "Ekstra",
          summary: "Ditambahkan dari fitur tambahan.",
        },
      ],
      note: "F-001 ringkas",
      summaryNote: "Selesai.",
    };

    const parsed = parseFeatureFinalPayload(JSON.stringify(finalPayload));
    expect(parsed?.totalSelected).toBe(2);
    expect(parsed?.changes).toHaveLength(2);
    expect(groupFinalFeaturesByCategory(parsed!).map((g) => g.category)).toEqual([
      "Inti",
      "Ekstra",
    ]);

    expect(parseFeatureFinalPayload("{rusak")).toBeNull();
    expect(parseFeatureFinalState(null)).toEqual({ confirmed: false });
    expect(
      parseFeatureFinalState(
        JSON.stringify({ confirmed: true, confirmedAt: "2026-12-22T00:00:00.000Z" })
      )
    ).toEqual({ confirmed: true, confirmedAt: "2026-12-22T00:00:00.000Z" });
  });

  describe("applyFeatureRevisions & lockProjectFeatures di DB", () => {
    let dataDir = "";
    const originalDataDir = process.env.DATA_DIR;
    const migrateScript = path.join(process.cwd(), "scripts", "migrate.mjs");

    beforeEach(() => {
      closeDb();
      dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rencanaku-feat-s17-"));
      process.env.DATA_DIR = dataDir;
      execFileSync(process.execPath, [migrateScript], {
        env: { ...process.env, DATA_DIR: dataDir },
        stdio: "pipe",
      });
    });

    afterEach(() => {
      closeDb();
      if (originalDataDir === undefined) {
        delete process.env.DATA_DIR;
      } else {
        process.env.DATA_DIR = originalDataDir;
      }
      fs.rmSync(dataDir, { recursive: true, force: true });
    });

    it("memperbarui fitur, menambah kode baru berlanjut tanpa memakai ulang kode terhapus, lalu mengunci", () => {
      const db = getDb();
      const project = createProject(db, { title: "Uji Revisi Fitur" });
      replaceDraftFeaturesFromPipeline(db, project.id, [
        makeDraft({ name: "Login", source: "ai", tier: "MVP" }),
        makeDraft({ name: "Arsip", source: "ai", tier: "Lanjutan" }),
      ]);
      recordDeletedFeatureCodes(db, project.id, ["F-010"]);

      const revised = applyFeatureRevisions(db, project.id, {
        updates: [
          {
            code: "F-001",
            name: "Login Cepat",
            description: "Masuk dengan email & tautan ajaib.",
          },
        ],
        additions: [
          {
            name: "Notifikasi WA",
            description: "Kirim ringkasan lewat WhatsApp.",
            category: "Fitur Tambahan",
          },
        ],
      });

      expect(revised.updated).toHaveLength(1);
      expect(revised.updated[0]?.before.name).toBe("Login");
      expect(revised.updated[0]?.after.name).toBe("Login Cepat");
      expect(revised.added).toHaveLength(1);
      expect(revised.added[0]?.code).toBe("F-011");
      expect(revised.added[0]?.source).toBe("user");
      expect(revised.added[0]?.selected).toBe(1);

      const lockedChanges = lockProjectFeatures(db, project.id);
      expect(lockedChanges).toBe(3);

      const allAfterLock = listProjectFeatures(db, project.id);
      expect(allAfterLock.every((f) => f.locked === 1)).toBe(true);

      // Setelah terkunci, applyFeatureRevisions tidak lagi memodifikasi fitur lama
      const afterLockRev = applyFeatureRevisions(db, project.id, {
        updates: [{ code: "F-001", name: "Seharusnya Diabaikan" }],
        additions: [],
      });
      expect(afterLockRev.updated).toHaveLength(0);
    });
  });
});
