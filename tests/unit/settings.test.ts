import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { describe, expect, it } from "vitest";
import type { AppDatabase } from "@/server/db/client";
import { modelsCache, SCHEMA_TABLES } from "@/server/db/schema";
import {
  clearModelsCache,
  maskApiKeyLast4,
  normalizeBaseUrl,
  redactSecretValue,
  updateSettingsSchema,
} from "@/server/db/settings";

describe("normalisasi dan validasi settings", () => {
  it("menormalkan Base URL valid termasuk localhost dan trailing slash", () => {
    expect(normalizeBaseUrl("https://api.example.com/v1/")).toEqual({
      ok: true,
      value: "https://api.example.com/v1",
    });
    expect(normalizeBaseUrl("https://api.example.com/v1///")).toEqual({
      ok: true,
      value: "https://api.example.com/v1",
    });
    expect(normalizeBaseUrl("http://localhost:11434/")).toEqual({
      ok: true,
      value: "http://localhost:11434",
    });
    expect(normalizeBaseUrl("  http://127.0.0.1:4000/v1/  ")).toEqual({
      ok: true,
      value: "http://127.0.0.1:4000/v1",
    });
  });

  it("menolak Base URL tanpa skema, berisi spasi, non-http, atau berisi kredensial", () => {
    expect(normalizeBaseUrl("").ok).toBe(false);
    expect(normalizeBaseUrl("api.example.com/v1").ok).toBe(false);
    expect(normalizeBaseUrl("ftp://api.example.com/v1").ok).toBe(false);
    expect(normalizeBaseUrl("https://api.example.com/v 1").ok).toBe(false);
    expect(normalizeBaseUrl("https://user:pass@api.example.com/v1").ok).toBe(
      false
    );
    expect(normalizeBaseUrl("https://api.example.com/v1?foo=bar").ok).toBe(
      false
    );
  });

  it("memvalidasi rentang pengaturan umum dan konflik apiKey/clearApiKey", () => {
    const valid = updateSettingsSchema.safeParse({
      gateway: { name: "Utama", baseUrl: "http://localhost:8080/v1/" },
      general: {
        speechLang: "id-ID",
        transcriptionModel: "whisper-1",
        frameCount: 12,
        contextBudget: 24000,
        autoReview: true,
        showCost: false,
      },
      apiKey: "sk-test-123456",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.gateway?.baseUrl).toBe("http://localhost:8080/v1");
    }

    const lowFrame = updateSettingsSchema.safeParse({
      general: { frameCount: 3 },
    });
    expect(lowFrame.success).toBe(false);
    if (!lowFrame.success) {
      expect(lowFrame.error.issues[0]?.message).toContain("4");
      expect(lowFrame.error.issues[0]?.message).toContain("24");
    }

    const highFrame = updateSettingsSchema.safeParse({
      general: { frameCount: 25 },
    });
    expect(highFrame.success).toBe(false);

    const lowBudget = updateSettingsSchema.safeParse({
      general: { contextBudget: 3999 },
    });
    expect(lowBudget.success).toBe(false);
    if (!lowBudget.success) {
      expect(lowBudget.error.issues[0]?.message).toContain("4000");
      expect(lowBudget.error.issues[0]?.message).toContain("200000");
    }

    const highBudget = updateSettingsSchema.safeParse({
      general: { contextBudget: 250000 },
    });
    expect(highBudget.success).toBe(false);

    const badLang = updateSettingsSchema.safeParse({
      general: { speechLang: "invalid lang!" },
    });
    expect(badLang.success).toBe(false);

    const conflictKey = updateSettingsSchema.safeParse({
      apiKey: "sk-baru-1234",
      clearApiKey: true,
    });
    expect(conflictKey.success).toBe(false);
  });

  it("menyembunyikan key pendek dan meredaksi nilai rahasia dari pesan", () => {
    expect(maskApiKeyLast4(null)).toBeNull();
    expect(maskApiKeyLast4("abc")).toBeNull();
    expect(maskApiKeyLast4("abcd")).toBeNull();
    expect(maskApiKeyLast4("sk-secret-9876")).toBe("9876");

    const secret = "sk-super-secret-value-1234";
    expect(redactSecretValue(`Error with ${secret} leaked`, secret)).toBe(
      "Error with [REDACTED] leaked"
    );
  });

  it("clearModelsCache aman saat tabel belum ada, kosong, atau berisi data", () => {
    const emptySqlite = new Database(":memory:");
    const emptyDb = drizzle(emptySqlite, {
      schema: SCHEMA_TABLES,
    }) as unknown as AppDatabase;
    // Tabel models_cache belum dibuat -> tetap aman tanpa melempar error
    expect(clearModelsCache(emptyDb)).toBe(0);

    emptySqlite.exec(`
      CREATE TABLE models_cache (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        supports_image INTEGER NOT NULL DEFAULT 0,
        capability_source TEXT NOT NULL DEFAULT 'auto',
        price_in REAL,
        price_out REAL,
        available INTEGER NOT NULL DEFAULT 1,
        fetched_at TEXT NOT NULL
      );
    `);
    expect(clearModelsCache(emptyDb)).toBe(0);

    emptyDb
      .insert(modelsCache)
      .values({
        id: "gpt-4.1",
        label: "GPT-4.1",
        fetched_at: new Date().toISOString(),
      })
      .run();
    expect(clearModelsCache(emptyDb)).toBe(1);
    expect(emptyDb.select().from(modelsCache).all()).toHaveLength(0);

    emptySqlite.close();
  });
});
