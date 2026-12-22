export function formatRelativeTime(
  isoDate: string,
  now: Date = new Date()
): string {
  const timestamp = Date.parse(isoDate);
  if (Number.isNaN(timestamp)) {
    return "";
  }

  const diffSeconds = Math.floor((now.getTime() - timestamp) / 1000);
  if (diffSeconds < 60) {
    return "Baru saja";
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} menit lalu`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} jam lalu`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays} hari lalu`;
  }

  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) {
    return `${diffMonths} bulan lalu`;
  }

  const diffYears = Math.floor(diffDays / 365);
  return `${diffYears} tahun lalu`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb < 10 ? kb.toFixed(1).replace(".", ",") : Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(".", ",")} MB`;
}

export function formatTokenEstimate(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens));
  return `~${safe.toLocaleString("id-ID")} token`;
}

export function calculateTokenCost(
  tokensIn: number,
  tokensOut: number,
  priceIn: number | null,
  priceOut: number | null
): number | null {
  if (priceIn === null && priceOut === null) {
    return null;
  }
  const safeIn = Math.max(0, tokensIn);
  const safeOut = Math.max(0, tokensOut);
  const cost =
    (safeIn * (priceIn ?? 0) + safeOut * (priceOut ?? 0)) / 1_000_000;
  return Number.isFinite(cost) ? cost : null;
}

/**
 * Memformat perkiraan biaya USD dengan 4 angka penting (PRD FR-38).
 * Menghindari notasi ilmiah untuk nominal kecil.
 */
export function formatCostUsd(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) {
    return "$0,000";
  }
  const significant = Number(cost.toPrecision(4));
  let formatted: string;
  if (significant >= 1000) {
    formatted = significant.toLocaleString("id-ID", {
      maximumSignificantDigits: 4,
    });
  } else {
    const raw = significant.toPrecision(4);
    if (raw.includes("e") || raw.includes("E")) {
      const fixed = significant.toFixed(8).replace(/0+$/, "");
      formatted = fixed.replace(".", ",");
    } else {
      formatted = raw.replace(".", ",");
    }
  }
  return `$${formatted}`;
}
