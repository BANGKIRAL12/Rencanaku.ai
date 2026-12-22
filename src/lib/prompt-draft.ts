export interface DraftStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const PROMPT_DRAFT_DEBOUNCE_MS = 500;
const DRAFT_KEY_PREFIX = "rencanaku:prompt-draft:";

export function getPromptDraftKey(scope: string): string {
  const safeScope = scope.trim() || "home";
  return `${DRAFT_KEY_PREFIX}${safeScope}`;
}

export function getBrowserStorage(): DraftStorageLike | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPromptDraft(
  scope: string,
  storage: DraftStorageLike | null = getBrowserStorage()
): string {
  if (!storage) {
    return "";
  }
  try {
    return storage.getItem(getPromptDraftKey(scope)) ?? "";
  } catch {
    return "";
  }
}

export function writePromptDraft(
  scope: string,
  text: string,
  storage: DraftStorageLike | null = getBrowserStorage()
): void {
  if (!storage) {
    return;
  }
  const key = getPromptDraftKey(scope);
  try {
    if (text.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, text);
    }
  } catch {
    // Abaikan kesalahan kuota atau mode privat browser.
  }
}

export function clearPromptDraft(
  scope: string,
  storage: DraftStorageLike | null = getBrowserStorage()
): void {
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(getPromptDraftKey(scope));
  } catch {
    // Abaikan kesalahan akses storage.
  }
}
