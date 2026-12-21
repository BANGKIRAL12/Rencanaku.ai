/**
 * Validasi parameter redirect `next` agar hanya menerima path internal relatif.
 * Mencegah open redirect (URL absolut, protocol-relative `//`, backslash, atau loop `/login`).
 */
export function sanitizeNextPath(raw: unknown): string {
  if (typeof raw !== "string") {
    return "/";
  }

  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("/")) {
    return "/";
  }

  if (trimmed.startsWith("//") || trimmed.includes("\\")) {
    return "/";
  }

  // Tolak karakter kontrol ASCII
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return "/";
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed, "http://internal.local");
  } catch {
    return "/";
  }

  if (parsed.origin !== "http://internal.local") {
    return "/";
  }

  if (parsed.pathname === "/login" || parsed.pathname.startsWith("/login/")) {
    return "/";
  }

  if (parsed.pathname.startsWith("/api/")) {
    return "/";
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
