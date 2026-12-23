export const STACK_CUSTOM_OPTION_VALUE = "__custom__";
export const STACK_CUSTOM_MAX_LENGTH = 500;
export const STACK_STATE_DEBOUNCE_MS = 600;
export const STACK_STATE_MAX_RETRIES = 3;
export const STACK_MIN_QUESTIONS = 4;
export const STACK_MAX_QUESTIONS = 8;
export const STACK_MIN_OPTIONS = 2;
export const STACK_MAX_OPTIONS = 5;
export const STACK_ANSWERS_DECISION_KEY = "stack_answers";
export const STACK_CANDIDATES_DECISION_KEY = "stack_candidates";
export const STACK_FINAL_DECISION_KEY = "stack_final";

export type StackEcosystem = "npm" | "pypi" | "runtime" | "lain";
export type StackRegistryStatus = "ok" | "partial" | "unreachable";
export type StackVerificationItemStatus =
  | "verified"
  | "warning"
  | "unverified"
  | "unreachable";

export interface StackConfirmRow {
  layer: string;
  name: string;
  choice: string;
  ecosystem: StackEcosystem;
  version: string;
  purpose: string;
  reason: string;
  verified: boolean;
  verifiedAt: string | null;
  status: StackVerificationItemStatus;
  warnings: string[];
  deprecated?: boolean;
  lastReleaseAt?: string | null;
  enginesNode?: string | null;
  peerDependencies?: Record<string, string>;
  resolvedFrom?: string | null;
}

export interface StackConfirmRoute {
  path: string;
  purpose: string;
}

export interface StackCompatResolutionNote {
  packageName: string;
  fromVersion: string;
  toVersion: string;
  reason: string;
}

export interface StackReplacedPackageNote {
  originalName: string;
  replacementName: string;
  reason: string;
}

export interface StackConfirmPayload {
  runtime: string;
  runtimeVersion: string | null;
  packageManager: string;
  rows: StackConfirmRow[];
  routes: StackConfirmRoute[];
  installCommand: string;
  notes: string[];
  registryStatus: StackRegistryStatus;
  unreachableRegistries?: string[];
  resolvedConflicts?: StackCompatResolutionNote[];
  replacedPackages?: StackReplacedPackageNote[];
  unverifiedMode?: boolean;
  instruction?: string | null;
}

export interface StackConfirmState {
  approved?: boolean;
  approvedAt?: string;
  continueUnverified?: boolean;
}

export interface StackFinalDecision {
  sourceMessageId: string;
  runtime: string;
  runtimeVersion: string | null;
  packageManager: string;
  installCommand: string;
  routes: StackConfirmRoute[];
  itemCount: number;
  verifiedCount: number;
  unverifiedCount: number;
  approvedAt: string;
}

export interface StackQuestionOption {
  value: string;
  label: string;
  description?: string;
  recommended?: boolean;
}

export interface StackQuestionItem {
  id: string;
  title: string;
  help?: string;
  options: StackQuestionOption[];
  allowCustom: true;
}

export interface StackWizardPayload {
  questions: StackQuestionItem[];
  instruction?: string | null;
}

export interface StackAnswerEntry {
  value: string;
  custom?: string;
}

export interface StackWizardState {
  currentIndex: number;
  answers: Record<string, StackAnswerEntry>;
  submitted?: boolean;
  submittedAt?: string;
}

export interface StackAnswerSummaryItem {
  id: string;
  title: string;
  answerValue: string;
  answerLabel: string;
  custom?: string;
}

export interface StackAnswersDecision {
  sourceMessageId: string;
  answers: Record<string, StackAnswerEntry>;
  items: StackAnswerSummaryItem[];
  submittedAt: string;
}

export function buildDefaultStackWizardState(): StackWizardState {
  return {
    currentIndex: 0,
    answers: {},
    submitted: false,
  };
}

export function clampStackWizardIndex(
  index: number,
  totalQuestions: number
): number {
  if (totalQuestions <= 0 || !Number.isFinite(index)) {
    return 0;
  }
  const intIndex = Math.trunc(index);
  return Math.max(0, Math.min(totalQuestions - 1, intIndex));
}

export function isStackQuestionAnswered(
  question: StackQuestionItem,
  answer: StackAnswerEntry | undefined
): boolean {
  if (!answer || typeof answer.value !== "string") {
    return false;
  }
  const value = answer.value.trim();
  if (!value) {
    return false;
  }
  if (value === STACK_CUSTOM_OPTION_VALUE) {
    return typeof answer.custom === "string" && answer.custom.trim().length > 0;
  }
  return question.options.some((opt) => opt.value === value);
}

export function countAnsweredStackQuestions(
  questions: ReadonlyArray<StackQuestionItem>,
  answers: Record<string, StackAnswerEntry>
): number {
  let count = 0;
  for (const question of questions) {
    if (isStackQuestionAnswered(question, answers[question.id])) {
      count += 1;
    }
  }
  return count;
}

export function areAllStackQuestionsAnswered(
  questions: ReadonlyArray<StackQuestionItem>,
  answers: Record<string, StackAnswerEntry>
): boolean {
  if (questions.length === 0) {
    return false;
  }
  return questions.every((question) =>
    isStackQuestionAnswered(question, answers[question.id])
  );
}

export function sanitizeStackWizardAnswers(
  payload: StackWizardPayload,
  rawAnswers: Record<string, StackAnswerEntry>
): Record<string, StackAnswerEntry> {
  const result: Record<string, StackAnswerEntry> = {};

  for (const question of payload.questions) {
    const entry = rawAnswers[question.id];
    if (!entry || typeof entry.value !== "string") {
      continue;
    }
    const trimmedValue = entry.value.trim();
    if (!trimmedValue) {
      continue;
    }

    if (trimmedValue === STACK_CUSTOM_OPTION_VALUE) {
      const trimmedCustom =
        typeof entry.custom === "string"
          ? entry.custom.trim().slice(0, STACK_CUSTOM_MAX_LENGTH)
          : "";
      result[question.id] = {
        value: STACK_CUSTOM_OPTION_VALUE,
        ...(trimmedCustom ? { custom: trimmedCustom } : {}),
      };
      continue;
    }

    if (question.options.some((opt) => opt.value === trimmedValue)) {
      result[question.id] = { value: trimmedValue };
    }
  }

  return result;
}

export function resolveStackAnswerLabel(
  question: StackQuestionItem,
  answer: StackAnswerEntry | undefined
): string {
  if (!answer) {
    return "";
  }
  if (answer.value === STACK_CUSTOM_OPTION_VALUE) {
    return (answer.custom ?? "").trim();
  }
  const matched = question.options.find((opt) => opt.value === answer.value);
  return matched ? matched.label : answer.value;
}

export function parseStackWizardPayload(
  raw: string | null | undefined
): StackWizardPayload | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.questions)) {
    return null;
  }

  const questions: StackQuestionItem[] = [];
  const seenQuestionIds = new Set<string>();

  for (const entry of rec.questions) {
    if (!entry || typeof entry !== "object") {
      continue;
    }
    const q = entry as Record<string, unknown>;
    if (
      typeof q.id !== "string" ||
      !q.id.trim() ||
      typeof q.title !== "string" ||
      !q.title.trim() ||
      !Array.isArray(q.options)
    ) {
      continue;
    }

    const qId = q.id.trim();
    if (seenQuestionIds.has(qId)) {
      continue;
    }

    const options: StackQuestionOption[] = [];
    const seenOptionValues = new Set<string>();

    for (const rawOpt of q.options) {
      if (!rawOpt || typeof rawOpt !== "object") {
        continue;
      }
      const opt = rawOpt as Record<string, unknown>;
      if (
        typeof opt.value !== "string" ||
        !opt.value.trim() ||
        typeof opt.label !== "string" ||
        !opt.label.trim()
      ) {
        continue;
      }
      const val = opt.value.trim();
      if (val === STACK_CUSTOM_OPTION_VALUE || seenOptionValues.has(val)) {
        continue;
      }
      seenOptionValues.add(val);
      options.push({
        value: val,
        label: opt.label.trim(),
        ...(typeof opt.description === "string" && opt.description.trim()
          ? { description: opt.description.trim() }
          : {}),
        ...(opt.recommended === true ? { recommended: true } : {}),
      });
    }

    if (options.length < STACK_MIN_OPTIONS) {
      continue;
    }

    seenQuestionIds.add(qId);
    questions.push({
      id: qId,
      title: q.title.trim(),
      ...(typeof q.help === "string" && q.help.trim()
        ? { help: q.help.trim() }
        : {}),
      options: options.slice(0, STACK_MAX_OPTIONS),
      allowCustom: true,
    });
  }

  if (questions.length === 0) {
    return null;
  }

  return {
    questions: questions.slice(0, STACK_MAX_QUESTIONS),
    instruction:
      typeof rec.instruction === "string" && rec.instruction.trim()
        ? rec.instruction.trim()
        : null,
  };
}

export function parseStackWizardState(
  raw: string | null | undefined,
  payload: StackWizardPayload
): StackWizardState {
  const fallback = buildDefaultStackWizardState();
  if (!raw) {
    return fallback;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return fallback;
  }
  if (!parsed || typeof parsed !== "object") {
    return fallback;
  }

  const rec = parsed as Record<string, unknown>;
  const rawAnswers: Record<string, StackAnswerEntry> = {};

  if (rec.answers && typeof rec.answers === "object" && !Array.isArray(rec.answers)) {
    for (const [qId, val] of Object.entries(rec.answers as Record<string, unknown>)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) {
        continue;
      }
      const entry = val as Record<string, unknown>;
      if (typeof entry.value !== "string") {
        continue;
      }
      rawAnswers[qId] = {
        value: entry.value,
        ...(typeof entry.custom === "string" ? { custom: entry.custom } : {}),
      };
    }
  }

  const answers = sanitizeStackWizardAnswers(payload, rawAnswers);
  const currentIndex =
    typeof rec.currentIndex === "number"
      ? clampStackWizardIndex(rec.currentIndex, payload.questions.length)
      : 0;
  const submitted = rec.submitted === true;
  const submittedAt =
    typeof rec.submittedAt === "string" ? rec.submittedAt : undefined;

  return {
    currentIndex,
    answers,
    submitted,
    ...(submittedAt ? { submittedAt } : {}),
  };
}

const VALID_ECOSYSTEMS = new Set<StackEcosystem>([
  "npm",
  "pypi",
  "runtime",
  "lain",
]);
const VALID_REGISTRY_STATUS = new Set<StackRegistryStatus>([
  "ok",
  "partial",
  "unreachable",
]);
const VALID_ITEM_STATUS = new Set<StackVerificationItemStatus>([
  "verified",
  "warning",
  "unverified",
  "unreachable",
]);

function parseStringRecord(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof k === "string" && k.trim() && typeof v === "string" && v.trim()) {
      result[k.trim()] = v.trim();
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function parseStackConfirmPayload(
  raw: string | null | undefined
): StackConfirmPayload | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const rec = parsed as Record<string, unknown>;
  if (!Array.isArray(rec.rows)) {
    return null;
  }

  const rows: StackConfirmRow[] = [];
  for (const entry of rec.rows) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      continue;
    }
    const r = entry as Record<string, unknown>;
    if (
      typeof r.layer !== "string" ||
      !r.layer.trim() ||
      typeof r.name !== "string" ||
      !r.name.trim()
    ) {
      continue;
    }
    const ecosystem =
      typeof r.ecosystem === "string" &&
      VALID_ECOSYSTEMS.has(r.ecosystem as StackEcosystem)
        ? (r.ecosystem as StackEcosystem)
        : "lain";
    const status =
      typeof r.status === "string" &&
      VALID_ITEM_STATUS.has(r.status as StackVerificationItemStatus)
        ? (r.status as StackVerificationItemStatus)
        : r.verified === true
          ? "verified"
          : "unverified";
    const peerDependencies = parseStringRecord(r.peerDependencies);
    rows.push({
      layer: r.layer.trim(),
      name: r.name.trim(),
      choice:
        typeof r.choice === "string" && r.choice.trim()
          ? r.choice.trim()
          : r.name.trim(),
      ecosystem,
      version:
        typeof r.version === "string" && r.version.trim()
          ? r.version.trim()
          : "tidak terverifikasi",
      purpose: typeof r.purpose === "string" ? r.purpose.trim() : "",
      reason: typeof r.reason === "string" ? r.reason.trim() : "",
      verified: r.verified === true,
      verifiedAt: typeof r.verifiedAt === "string" ? r.verifiedAt : null,
      status,
      warnings: Array.isArray(r.warnings)
        ? r.warnings.filter((w): w is string => typeof w === "string" && w.trim().length > 0)
        : [],
      ...(typeof r.deprecated === "boolean" ? { deprecated: r.deprecated } : {}),
      ...(typeof r.lastReleaseAt === "string" || r.lastReleaseAt === null
        ? { lastReleaseAt: r.lastReleaseAt }
        : {}),
      ...(typeof r.enginesNode === "string" || r.enginesNode === null
        ? { enginesNode: r.enginesNode }
        : {}),
      ...(peerDependencies ? { peerDependencies } : {}),
      ...(typeof r.resolvedFrom === "string" ? { resolvedFrom: r.resolvedFrom } : {}),
    });
  }

  if (rows.length === 0) {
    return null;
  }

  const routes: StackConfirmRoute[] = [];
  if (Array.isArray(rec.routes)) {
    for (const entry of rec.routes) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const rt = entry as Record<string, unknown>;
      if (typeof rt.path === "string" && rt.path.trim()) {
        routes.push({
          path: rt.path.trim(),
          purpose: typeof rt.purpose === "string" ? rt.purpose.trim() : "",
        });
      }
    }
  }

  const resolvedConflicts: StackCompatResolutionNote[] = [];
  if (Array.isArray(rec.resolvedConflicts)) {
    for (const entry of rec.resolvedConflicts) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const item = entry as Record<string, unknown>;
      if (
        typeof item.packageName === "string" &&
        typeof item.fromVersion === "string" &&
        typeof item.toVersion === "string" &&
        typeof item.reason === "string"
      ) {
        resolvedConflicts.push({
          packageName: item.packageName,
          fromVersion: item.fromVersion,
          toVersion: item.toVersion,
          reason: item.reason,
        });
      }
    }
  }

  const replacedPackages: StackReplacedPackageNote[] = [];
  if (Array.isArray(rec.replacedPackages)) {
    for (const entry of rec.replacedPackages) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        continue;
      }
      const item = entry as Record<string, unknown>;
      if (
        typeof item.originalName === "string" &&
        typeof item.replacementName === "string" &&
        typeof item.reason === "string"
      ) {
        replacedPackages.push({
          originalName: item.originalName,
          replacementName: item.replacementName,
          reason: item.reason,
        });
      }
    }
  }

  const registryStatus =
    typeof rec.registryStatus === "string" &&
    VALID_REGISTRY_STATUS.has(rec.registryStatus as StackRegistryStatus)
      ? (rec.registryStatus as StackRegistryStatus)
      : "ok";

  return {
    runtime:
      typeof rec.runtime === "string" && rec.runtime.trim()
        ? rec.runtime.trim()
        : "Node.js LTS",
    runtimeVersion:
      typeof rec.runtimeVersion === "string" && rec.runtimeVersion.trim()
        ? rec.runtimeVersion.trim()
        : null,
    packageManager:
      typeof rec.packageManager === "string" && rec.packageManager.trim()
        ? rec.packageManager.trim()
        : "npm",
    rows,
    routes,
    installCommand:
      typeof rec.installCommand === "string" ? rec.installCommand.trim() : "",
    notes: Array.isArray(rec.notes)
      ? rec.notes.filter((n): n is string => typeof n === "string" && n.trim().length > 0)
      : [],
    registryStatus,
    ...(Array.isArray(rec.unreachableRegistries)
      ? {
          unreachableRegistries: rec.unreachableRegistries.filter(
            (u): u is string => typeof u === "string" && u.trim().length > 0
          ),
        }
      : {}),
    ...(resolvedConflicts.length > 0 ? { resolvedConflicts } : {}),
    ...(replacedPackages.length > 0 ? { replacedPackages } : {}),
    ...(rec.unverifiedMode === true ? { unverifiedMode: true } : {}),
    ...(typeof rec.instruction === "string" && rec.instruction.trim()
      ? { instruction: rec.instruction.trim() }
      : { instruction: null }),
  };
}

export function parseStackConfirmState(
  raw: string | null | undefined
): StackConfirmState {
  if (!raw) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }
  const rec = parsed as Record<string, unknown>;
  return {
    ...(rec.approved === true ? { approved: true } : {}),
    ...(typeof rec.approvedAt === "string" ? { approvedAt: rec.approvedAt } : {}),
    ...(rec.continueUnverified === true ? { continueUnverified: true } : {}),
  };
}
