import { calculateTokenCost, formatCostUsd } from "./format";
import { STRINGS } from "./strings";

export interface HeaderTokenDisplayInput {
  totalTokens: number;
  tokensIn: number;
  tokensOut: number;
  estimated: boolean;
  showCost: boolean;
  priceIn: number | null;
  priceOut: number | null;
}

export interface HeaderTokenDisplayResult {
  tokensText: string;
  costText: string | null;
  label: string;
  showCost: boolean;
}

/**
 * Menyusun label total token dan perkiraan biaya untuk header proyek (FR-38).
 * Perkiraan biaya hanya ditampilkan bila saklar `showCost` aktif dan
 * model memiliki harga (`priceIn` atau `priceOut` tidak null).
 */
export function buildHeaderTokenDisplay(
  input: HeaderTokenDisplayInput
): HeaderTokenDisplayResult {
  const safeTotal = Math.max(0, Math.round(input.totalTokens));
  const tokensText = STRINGS.project.tokenPlaceholder(
    safeTotal.toLocaleString("id-ID"),
    input.estimated
  );

  const hasModelPrice = input.priceIn !== null || input.priceOut !== null;
  if (!input.showCost || !hasModelPrice) {
    return {
      tokensText,
      costText: null,
      label: tokensText,
      showCost: false,
    };
  }

  const computedCost = calculateTokenCost(
    input.tokensIn,
    input.tokensOut,
    input.priceIn,
    input.priceOut
  );

  if (computedCost === null) {
    return {
      tokensText,
      costText: null,
      label: tokensText,
      showCost: false,
    };
  }

  const costText = formatCostUsd(computedCost);
  return {
    tokensText,
    costText,
    label: STRINGS.project.tokenWithCost(tokensText, costText),
    showCost: true,
  };
}
