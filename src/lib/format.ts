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
