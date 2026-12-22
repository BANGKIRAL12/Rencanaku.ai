import { describe, expect, it } from "vitest";
import {
  AI_SCHEMAS,
  buildJsonRepairPrompt,
  buildPromptedJsonSystemInstruction,
  designTokensSchema,
  docEditsSchema,
  extractJsonObject,
  featureBatchSchema,
  fixResultSchema,
  parseAndValidateAiJson,
  planOutputSchema,
  promptBlockOutSchema,
  routerResultSchema,
  stackCandidatesSchema,
  stackPlanSchema,
  stackQuestionsSchema,
  styleOptionsSchema,
} from "@/server/ai/schemas";

function makeValidQuestion(index: number) {
  return {
    id: `q${index}`,
    title: `Pertanyaan ${index}`,
    options: [
      { value: "a", label: "Opsi A", recommended: true },
      { value: "b", label: "Opsi B" },
    ],
    allowCustom: true as const,
  };
}

function makeValidStyleOption(index: number) {
  return {
    id: `style-${index}`,
    name: `Style ${index}`,
    mood: "Minimalis fokus",
    palette: {
      primary: "#111111",
      secondary: "#F2F2F2",
      background: "#FFFFFF",
      text: "#171717",
      accent: "#15803D",
      dark: {
        background: "#0D0D0D",
        text: "#EDEDED",
        primary: "#F5F5F5",
        accent: "#4ADE80",
      },
    },
    fonts: {
      heading: "Geist",
      body: "Geist",
      mono: "Geist Mono",
    },
    layout: "Satu kolom dengan sidebar overlay",
  };
}

function makeValidPlanStep(index: number) {
  return {
    code: `S-${String(index).padStart(2, "0")}`,
    phase: "Fondasi",
    title: `Langkah ${index}`,
    goal: `Tujuan langkah ${index}`,
    deliverable: `Berkas langkah ${index}`,
    dependsOn: index > 1 ? [`S-${String(index - 1).padStart(2, "0")}`] : [],
    prdRefs: ["F-001"],
    doneCriteria: ["Tes lulus dan aplikasi berjalan"],
    effort: "S" as const,
  };
}

describe("skema zod keluaran AI (PRD 9.3)", () => {
  it("memuat seluruh 11 skema wajib", () => {
    expect(Object.keys(AI_SCHEMAS)).toEqual([
      "RouterResult",
      "FeatureBatch",
      "StackQuestions",
      "StackCandidates",
      "StackPlan",
      "StyleOptions",
      "DesignTokens",
      "PlanOutput",
      "PromptBlockOut",
      "DocEdits",
      "FixResult",
    ]);
  });

  it("memvalidasi RouterResult dan batas panjang reason", () => {
    expect(
      routerResultSchema.safeParse({ intent: "proceed", reason: "Setuju lanjut" })
        .success
    ).toBe(true);
    expect(
      routerResultSchema.safeParse({ intent: "discuss" }).success
    ).toBe(true);
    expect(
      routerResultSchema.safeParse({ intent: "invalid" }).success
    ).toBe(false);
    expect(
      routerResultSchema.safeParse({
        intent: "revise",
        reason: "a".repeat(121),
      }).success
    ).toBe(false);
  });

  it("memvalidasi FeatureBatch (1-25 item dan batas karakter)", () => {
    const item = {
      name: "Login Bersama",
      description: "Autentikasi memakai satu password.",
      category: "Akses",
      tier: "MVP" as const,
      effort: "S" as const,
      source: "user" as const,
    };
    expect(featureBatchSchema.safeParse({ features: [item] }).success).toBe(true);
    expect(featureBatchSchema.safeParse({ features: [] }).success).toBe(false);
    expect(
      featureBatchSchema.safeParse({
        features: Array.from({ length: 26 }, () => item),
      }).success
    ).toBe(false);
    expect(
      featureBatchSchema.safeParse({
        features: [{ ...item, name: "x".repeat(61) }],
      }).success
    ).toBe(false);
    expect(
      featureBatchSchema.safeParse({
        features: [{ ...item, description: "x".repeat(201) }],
      }).success
    ).toBe(false);
  });

  it("memvalidasi StackQuestions, StackCandidates, dan StackPlan", () => {
    expect(
      stackQuestionsSchema.safeParse({
        questions: [1, 2, 3, 4].map(makeValidQuestion),
      }).success
    ).toBe(true);
    expect(
      stackQuestionsSchema.safeParse({
        questions: [1, 2, 3].map(makeValidQuestion),
      }).success
    ).toBe(false);
    expect(
      stackQuestionsSchema.safeParse({
        questions: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(makeValidQuestion),
      }).success
    ).toBe(false);
    expect(
      stackQuestionsSchema.safeParse({
        questions: [
          { ...makeValidQuestion(1), allowCustom: false },
          makeValidQuestion(2),
          makeValidQuestion(3),
          makeValidQuestion(4),
        ],
      }).success
    ).toBe(false);

    expect(
      stackCandidatesSchema.safeParse({
        items: [
          {
            layer: "Framework",
            name: "next",
            ecosystem: "npm",
            purpose: "Fullstack web",
            reason: "Terpadu",
          },
        ],
      }).success
    ).toBe(true);

    expect(
      stackPlanSchema.safeParse({
        runtime: "Node.js 22.x",
        packageManager: "npm",
        rows: [
          {
            layer: "Framework",
            choice: "Next.js",
            version: "16.5.3",
            reason: "Terpadu",
          },
        ],
        routes: [{ path: "/", purpose: "Beranda" }],
        installCommand: "npm install -E next@16.5.3",
        notes: ["Kompatibel"],
      }).success
    ).toBe(true);
  });

  it("memvalidasi StyleOptions (3-4 opsi, hex 6 digit) dan DesignTokens", () => {
    expect(
      styleOptionsSchema.safeParse({
        options: [1, 2, 3].map(makeValidStyleOption),
      }).success
    ).toBe(true);
    expect(
      styleOptionsSchema.safeParse({
        options: [1, 2].map(makeValidStyleOption),
      }).success
    ).toBe(false);

    const badHex = makeValidStyleOption(1);
    badHex.palette.primary = "#111";
    expect(
      styleOptionsSchema.safeParse({
        options: [badHex, makeValidStyleOption(2), makeValidStyleOption(3)],
      }).success
    ).toBe(false);

    expect(
      designTokensSchema.safeParse({
        colors: {
          light: { background: "#FFFFFF", text: "#171717" },
          dark: { background: "#0D0D0D", text: "#EDEDED" },
        },
        fonts: { sans: "Geist", mono: "Geist Mono", fallbacks: ["system-ui"] },
        typeScale: [{ name: "body", size: 14, lineHeight: 21, weight: 400 }],
        radius: { button: 8, card: 12 },
        spacing: [4, 8, 12, 16],
        shadows: { light: "0 1px 2px rgba(0,0,0,0.06)", dark: "none" },
        motion: { durations: { fast: 150 }, easing: "ease-out" },
        breakpoints: { sm: 640, md: 768 },
        components: [{ name: "Button", rules: ["Tinggi minimum 40px"] }],
      }).success
    ).toBe(true);
  });

  it("memvalidasi PlanOutput, PromptBlockOut, DocEdits, dan FixResult", () => {
    expect(
      planOutputSchema.safeParse({
        steps: Array.from({ length: 8 }, (_, idx) => makeValidPlanStep(idx + 1)),
      }).success
    ).toBe(true);
    expect(
      planOutputSchema.safeParse({
        steps: Array.from({ length: 7 }, (_, idx) => makeValidPlanStep(idx + 1)),
      }).success
    ).toBe(false);
    expect(
      planOutputSchema.safeParse({
        steps: [
          { ...makeValidPlanStep(1), doneCriteria: [] },
          ...Array.from({ length: 7 }, (_, idx) => makeValidPlanStep(idx + 2)),
        ],
      }).success
    ).toBe(false);

    const promptBlock = {
      title: "Step 1",
      description: "Siapkan fondasi",
      content: "Konteks: ...",
    };
    expect(promptBlockOutSchema.safeParse(promptBlock).success).toBe(true);
    expect(
      docEditsSchema.safeParse({
        edits: [{ old: "lama", new: "baru" }],
      }).success
    ).toBe(true);
    expect(docEditsSchema.safeParse({ edits: [] }).success).toBe(false);
    expect(
      docEditsSchema.safeParse({
        edits: Array.from({ length: 21 }, (_, idx) => ({
          old: `lama-${idx}`,
          new: `baru-${idx}`,
        })),
      }).success
    ).toBe(false);
    expect(
      fixResultSchema.safeParse({
        explanation: "Perbaiki impor yang hilang.",
        prompt: promptBlock,
      }).success
    ).toBe(true);
  });
});

describe("ekstraktor JSON dan pembantu perbaikan", () => {
  it("membuang pagar kode dan mengambil objek JSON seimbang pertama", () => {
    expect(
      extractJsonObject('Pengantar:\n```json\n{"intent":"proceed"}\n```\nPenutup')
    ).toBe('{"intent":"proceed"}');
    expect(
      extractJsonObject('```\n{"a":"nilai dengan } dan { di dalam string","b":1}\n```')
    ).toBe('{"a":"nilai dengan } dan { di dalam string","b":1}');
    expect(extractJsonObject('Teks awal {"x":1} teks tengah {"y":2}')).toBe(
      '{"x":1}'
    );
    expect(extractJsonObject('```json\n{"x": {"y": 2}}')).toBe('{"x": {"y": 2}}');
    expect(extractJsonObject("Tanpa objek sama sekali")).toBeNull();
    expect(extractJsonObject('{"terpotong": true')).toBeNull();
    expect(extractJsonObject("")).toBeNull();
  });

  it("mem-parse, memvalidasi, dan menghasilkan pesan galat zod yang jelas", () => {
    const ok = parseAndValidateAiJson(
      '```json\n{"intent":"discuss","reason":"Tanya"}\n```',
      routerResultSchema
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.data).toEqual({ intent: "discuss", reason: "Tanya" });
    }

    const noObj = parseAndValidateAiJson("Halo dunia", routerResultSchema);
    expect(noObj.ok).toBe(false);
    if (!noObj.ok) {
      expect(noObj.stage).toBe("extract");
    }

    const badJson = parseAndValidateAiJson("{intent: invalid}", routerResultSchema);
    expect(badJson.ok).toBe(false);
    if (!badJson.ok) {
      expect(badJson.stage).toBe("parse");
    }

    const badSchema = parseAndValidateAiJson(
      '```json\n{"reason":"tanpa intent"}\n```',
      routerResultSchema
    );
    expect(badSchema.ok).toBe(false);
    if (!badSchema.ok) {
      expect(badSchema.stage).toBe("schema");
      expect(badSchema.errorMessage).toContain("intent");
    }
  });

  it("menyusun instruksi mode prompted dan prompt perbaikan", () => {
    const sys = buildPromptedJsonSystemInstruction(
      "Kamu adalah Router.",
      routerResultSchema
    );
    expect(sys).toContain("Kamu adalah Router.");
    expect(sys).toContain("hanya satu objek JSON");
    expect(sys).toContain("intent");

    const repair = buildJsonRepairPrompt({
      errorMessage: "- intent: wajib diisi",
      truncated: true,
    });
    expect(repair).toContain("terpotong");
    expect(repair).toContain("- intent: wajib diisi");
  });
});
