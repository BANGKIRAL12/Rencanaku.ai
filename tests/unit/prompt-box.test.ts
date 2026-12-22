import { describe, expect, it } from "vitest";
import { filterModels, resolveActiveModelId } from "@/lib/model-filter";
import {
  clearPromptDraft,
  getPromptDraftKey,
  PROMPT_DRAFT_DEBOUNCE_MS,
  readPromptDraft,
  writePromptDraft,
  type DraftStorageLike,
} from "@/lib/prompt-draft";
import type { ModelRecord } from "@/types/models";
import {
  deriveProjectTitleFromPrompt,
  PROJECT_TITLE_AUTO_MAX_LENGTH,
} from "@/types/project";

function makeModel(
  id: string,
  label: string,
  options: Partial<ModelRecord> = {}
): ModelRecord {
  return {
    id,
    label,
    supportsImage: options.supportsImage ?? false,
    capabilitySource: options.capabilitySource ?? "auto",
    priceIn: options.priceIn ?? null,
    priceOut: options.priceOut ?? null,
    available: options.available ?? true,
    fetchedAt: options.fetchedAt ?? "2026-12-21T00:00:00.000Z",
  };
}

function createMemoryStorage(): DraftStorageLike {
  const data = new Map<string, string>();
  return {
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

describe("deriveProjectTitleFromPrompt", () => {
  it("merapikan spasi dan memotong judul sementara maksimal 40 karakter", () => {
    expect(deriveProjectTitleFromPrompt("   ")).toBe("Proyek tanpa judul");
    expect(deriveProjectTitleFromPrompt("Aplikasi\n  catatan   harian")).toBe(
      "Aplikasi catatan harian"
    );

    const longPrompt =
      "Saya ingin membangun aplikasi manajemen proyek kolaboratif lengkap dengan papan kanban";
    const derived = deriveProjectTitleFromPrompt(longPrompt);
    expect(derived.length).toBeLessThanOrEqual(PROJECT_TITLE_AUTO_MAX_LENGTH);
    expect(derived).toBe(
      Array.from(longPrompt).slice(0, PROJECT_TITLE_AUTO_MAX_LENGTH).join("").trim()
    );
  });
});

describe("filterModels", () => {
  it("menyaring 200 model untuk kata kunci 'gpt' di bawah 100 ms", () => {
    const models: ModelRecord[] = [];
    for (let i = 0; i < 200; i += 1) {
      if (i % 5 === 0) {
        models.push(
          makeModel(`openai/gpt-4o-${i}`, `GPT-4o Mini ${i}`, {
            supportsImage: i % 10 === 0,
            available: i !== 195,
          })
        );
      } else {
        models.push(
          makeModel(`provider/claude-sonnet-${i}`, `Claude Sonnet ${i}`)
        );
      }
    }

    const startedAt = performance.now();
    const filtered = filterModels(models, "gpt");
    const elapsedMs = performance.now() - startedAt;

    expect(filtered).toHaveLength(40);
    expect(elapsedMs).toBeLessThan(100);
    expect(filtered[0]?.available).toBe(true);
    expect(filtered[filtered.length - 1]?.available).toBe(false);
  });

  it("memprioritaskan awalan model tersedia dan mengembalikan seluruh daftar saat kueri kosong", () => {
    const models = [
      makeModel("openrouter/gpt-4.1", "Router GPT-4.1"),
      makeModel("gpt-5", "GPT-5", { available: false }),
      makeModel("gpt-4o", "GPT-4o"),
      makeModel("claude-4", "Claude 4"),
    ];

    expect(filterModels(models, "   ")).toHaveLength(4);
    expect(filterModels(models, "GPT").map((m) => m.id)).toEqual([
      "gpt-4o",
      "openrouter/gpt-4.1",
      "gpt-5",
    ]);
    expect(filterModels(models, "tidak-ada")).toEqual([]);
  });
});

describe("resolveActiveModelId", () => {
  it("memilih model tersedia pertama dari urutan prioritas lalu jatuh ke model tersedia pertama", () => {
    const models = [
      makeModel("old-default", "Old Default", { available: false }),
      makeModel("alpha", "Alpha"),
      makeModel("beta", "Beta"),
    ];

    expect(resolveActiveModelId(models, ["old-default", "beta"])).toBe("beta");
    expect(resolveActiveModelId(models, ["old-default", null])).toBe("alpha");
    expect(resolveActiveModelId([], ["alpha"])).toBeNull();
  });
});

describe("prompt-draft", () => {
  it("menyimpan, membaca, dan menghapus draf per proyek secara terpisah", () => {
    const storage = createMemoryStorage();
    expect(PROMPT_DRAFT_DEBOUNCE_MS).toBe(500);
    expect(getPromptDraftKey("home")).toBe("rencanaku:prompt-draft:home");
    expect(getPromptDraftKey("proj-1")).toBe("rencanaku:prompt-draft:proj-1");

    expect(readPromptDraft("home", storage)).toBe("");
    writePromptDraft("home", "Ide aplikasi kasir", storage);
    writePromptDraft("proj-1", "Tambahkan fitur laporan", storage);

    expect(readPromptDraft("home", storage)).toBe("Ide aplikasi kasir");
    expect(readPromptDraft("proj-1", storage)).toBe("Tambahkan fitur laporan");

    clearPromptDraft("home", storage);
    expect(readPromptDraft("home", storage)).toBe("");
    expect(readPromptDraft("proj-1", storage)).toBe("Tambahkan fitur laporan");

    writePromptDraft("proj-1", "", storage);
    expect(readPromptDraft("proj-1", storage)).toBe("");
  });
});
