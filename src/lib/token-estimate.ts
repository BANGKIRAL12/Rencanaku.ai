import { countTokens } from "gpt-tokenizer";

export const PROMPT_TOKEN_DISPLAY_THRESHOLD = 500;

/**
 * Perkiraan jumlah token teks memakai gpt-tokenizer.
 * Diberi label "perkiraan" pada UI karena model non-OpenAI berbeda.
 */
export function estimateTokensClientSafe(text: string): number {
  if (!text) {
    return 0;
  }
  try {
    return countTokens(text);
  } catch {
    return Math.ceil(text.length / 4);
  }
}
