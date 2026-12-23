import { describe, expect, it } from "vitest";
import { stackQuestionsSchema } from "@/server/ai/schemas";
import { stackWizardStateSchema } from "@/server/db/stack";
import {
  areAllStackQuestionsAnswered,
  clampStackWizardIndex,
  countAnsweredStackQuestions,
  isStackQuestionAnswered,
  parseStackWizardPayload,
  parseStackWizardState,
  resolveStackAnswerLabel,
  sanitizeStackWizardAnswers,
  STACK_CUSTOM_MAX_LENGTH,
  STACK_CUSTOM_OPTION_VALUE,
  type StackQuestionItem,
  type StackWizardPayload,
} from "@/types/stack";

function buildSampleQuestions(): StackQuestionItem[] {
  return [
    {
      id: "stack_utama",
      title: "Stack utama?",
      options: [
        { value: "nextjs", label: "Next.js", description: "Fullstack TS", recommended: true },
        { value: "remix", label: "Remix" },
      ],
      allowCustom: true,
    },
    {
      id: "database",
      title: "Database?",
      options: [
        { value: "sqlite", label: "SQLite", recommended: true },
        { value: "postgres", label: "PostgreSQL" },
      ],
      allowCustom: true,
    },
    {
      id: "hosting",
      title: "Hosting?",
      options: [
        { value: "vps", label: "VPS", recommended: true },
        { value: "paas", label: "PaaS" },
      ],
      allowCustom: true,
    },
    {
      id: "bahasa",
      title: "Bahasa?",
      options: [
        { value: "ts", label: "TypeScript", recommended: true },
        { value: "js", label: "JavaScript" },
      ],
      allowCustom: true,
    },
  ];
}

describe("helper wizard pertanyaan stack", () => {
  it("memvalidasi jawaban per pertanyaan termasuk aturan Lainnya kosong tidak dihitung", () => {
    const [q1] = buildSampleQuestions();
    expect(isStackQuestionAnswered(q1!, undefined)).toBe(false);
    expect(isStackQuestionAnswered(q1!, { value: "" })).toBe(false);
    expect(isStackQuestionAnswered(q1!, { value: "tidak-ada" })).toBe(false);
    expect(isStackQuestionAnswered(q1!, { value: "nextjs" })).toBe(true);
    expect(
      isStackQuestionAnswered(q1!, { value: STACK_CUSTOM_OPTION_VALUE })
    ).toBe(false);
    expect(
      isStackQuestionAnswered(q1!, {
        value: STACK_CUSTOM_OPTION_VALUE,
        custom: "   ",
      })
    ).toBe(false);
    expect(
      isStackQuestionAnswered(q1!, {
        value: STACK_CUSTOM_OPTION_VALUE,
        custom: "Astro + Express",
      })
    ).toBe(true);
  });

  it("menghitung progres, kelengkapan, dan clamping indeks dengan aman", () => {
    const questions = buildSampleQuestions();
    const partial = {
      stack_utama: { value: "nextjs" },
      database: { value: STACK_CUSTOM_OPTION_VALUE, custom: "   " },
      hosting: { value: STACK_CUSTOM_OPTION_VALUE, custom: "Fly.io" },
    };

    expect(countAnsweredStackQuestions(questions, partial)).toBe(2);
    expect(areAllStackQuestionsAnswered(questions, partial)).toBe(false);

    const complete = {
      ...partial,
      database: { value: STACK_CUSTOM_OPTION_VALUE, custom: "DuckDB" },
      bahasa: { value: "ts" },
    };
    expect(countAnsweredStackQuestions(questions, complete)).toBe(4);
    expect(areAllStackQuestionsAnswered(questions, complete)).toBe(true);
    expect(areAllStackQuestionsAnswered([], complete)).toBe(false);

    expect(clampStackWizardIndex(-3, 4)).toBe(0);
    expect(clampStackWizardIndex(1.9, 4)).toBe(1);
    expect(clampStackWizardIndex(99, 4)).toBe(3);
    expect(clampStackWizardIndex(2, 0)).toBe(0);
    expect(clampStackWizardIndex(Number.NaN, 4)).toBe(0);
  });

  it("membersihkan jawaban dan menyelesaikan label tampilan untuk opsi biasa dan Lainnya", () => {
    const payload: StackWizardPayload = { questions: buildSampleQuestions() };
    const sanitized = sanitizeStackWizardAnswers(payload, {
      stack_utama: { value: " nextjs ", custom: "diabaikan" },
      database: {
        value: STACK_CUSTOM_OPTION_VALUE,
        custom: `  ${"x".repeat(STACK_CUSTOM_MAX_LENGTH + 20)}  `,
      },
      hosting: { value: "opsi-palsu" },
      tidak_dikenal: { value: "foo" },
    });

    expect(sanitized.stack_utama).toEqual({ value: "nextjs" });
    expect(sanitized.database?.value).toBe(STACK_CUSTOM_OPTION_VALUE);
    expect(sanitized.database?.custom).toHaveLength(STACK_CUSTOM_MAX_LENGTH);
    expect(sanitized.hosting).toBeUndefined();
    expect(sanitized.tidak_dikenal).toBeUndefined();

    expect(resolveStackAnswerLabel(payload.questions[0]!, { value: "nextjs" })).toBe(
      "Next.js"
    );
    expect(
      resolveStackAnswerLabel(payload.questions[1]!, {
        value: STACK_CUSTOM_OPTION_VALUE,
        custom: " SQLite lokal ",
      })
    ).toBe("SQLite lokal");
  });

  it("mem-parse payload dengan deduplikasi ID/value, filter sentinel custom, dan batas opsi", () => {
    const raw = JSON.stringify({
      instruction: "  Lewati database  ",
      questions: [
        {
          id: "q1",
          title: "Pertanyaan 1",
          options: [
            { value: "a", label: "Opsi A", description: "Desc A", recommended: true },
            { value: "a", label: "Duplikat A" },
            { value: STACK_CUSTOM_OPTION_VALUE, label: "Tabrakan Sentinel" },
            { value: "b", label: "Opsi B" },
            { value: "c", label: "Opsi C" },
            { value: "d", label: "Opsi D" },
            { value: "e", label: "Opsi E" },
            { value: "f", label: "Melebihi batas 5" },
          ],
          allowCustom: true,
        },
        {
          id: "q1",
          title: "Duplikat ID",
          options: [
            { value: "x", label: "X" },
            { value: "y", label: "Y" },
          ],
        },
        {
          id: "q_kurang",
          title: "Hanya 1 opsi",
          options: [{ value: "only", label: "Satu" }],
        },
      ],
    });

    const parsed = parseStackWizardPayload(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.instruction).toBe("Lewati database");
    expect(parsed!.questions).toHaveLength(1);
    expect(parsed!.questions[0]!.options.map((o) => o.value)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
    ]);
    expect(parsed!.questions[0]!.allowCustom).toBe(true);
    expect(parseStackWizardPayload("{rusak")).toBeNull();
  });

  it("mem-parse state wizard dan memvalidasi skema zod stackQuestionsSchema & stackWizardStateSchema", () => {
    const payload: StackWizardPayload = { questions: buildSampleQuestions() };
    const parsedState = parseStackWizardState(
      JSON.stringify({
        currentIndex: 99,
        answers: {
          stack_utama: { value: "nextjs" },
          database: { value: STACK_CUSTOM_OPTION_VALUE, custom: "LibSQL" },
          invalid_q: { value: "zzz" },
        },
        submitted: true,
        submittedAt: "2026-01-01T00:00:00.000Z",
      }),
      payload
    );

    expect(parsedState.currentIndex).toBe(3);
    expect(parsedState.answers.stack_utama).toEqual({ value: "nextjs" });
    expect(parsedState.answers.database).toEqual({
      value: STACK_CUSTOM_OPTION_VALUE,
      custom: "LibSQL",
    });
    expect(parsedState.answers.invalid_q).toBeUndefined();
    expect(parsedState.submitted).toBe(true);

    expect(
      stackQuestionsSchema.safeParse({ questions: buildSampleQuestions() }).success
    ).toBe(true);
    expect(
      stackQuestionsSchema.safeParse({
        questions: buildSampleQuestions().slice(0, 3),
      }).success
    ).toBe(false);
    expect(
      stackQuestionsSchema.safeParse({
        questions: buildSampleQuestions().map((q, idx) =>
          idx === 0 ? { ...q, options: q.options.slice(0, 1) } : q
        ),
      }).success
    ).toBe(false);

    expect(
      stackWizardStateSchema.safeParse({
        currentIndex: 1,
        answers: {
          stack_utama: { value: "nextjs" },
          database: { value: STACK_CUSTOM_OPTION_VALUE, custom: "My Custom DB" },
        },
      }).success
    ).toBe(true);
    expect(
      stackWizardStateSchema.safeParse({
        currentIndex: -1,
        answers: {},
      }).success
    ).toBe(false);
    expect(
      stackWizardStateSchema.safeParse({
        currentIndex: 0,
        answers: {
          database: {
            value: STACK_CUSTOM_OPTION_VALUE,
            custom: "a".repeat(STACK_CUSTOM_MAX_LENGTH + 1),
          },
        },
      }).success
    ).toBe(false);
  });
});
