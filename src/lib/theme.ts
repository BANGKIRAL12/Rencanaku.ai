export type Theme = "light" | "dark";

export const THEME_COOKIE_NAME = "theme";
export const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
export const DEFAULT_THEME: Theme = "light";

export interface ThemeCookieOptions {
  secure?: boolean;
  maxAge?: number;
  path?: string;
  sameSite?: "Lax" | "Strict" | "None";
  partitioned?: boolean;
}

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

export function parseTheme(value: unknown): Theme | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return isTheme(normalized) ? normalized : null;
}

export function resolveTheme(
  cookieValue: unknown,
  fallback: Theme = DEFAULT_THEME
): Theme {
  return parseTheme(cookieValue) ?? fallback;
}

export function getNextTheme(current: Theme): Theme {
  return current === "dark" ? "light" : "dark";
}

export function isEmbeddedInFrame(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getClientThemeCookieOptions(): ThemeCookieOptions {
  if (typeof window === "undefined") {
    return { sameSite: "Lax" };
  }
  const isHttps = window.location.protocol === "https:";
  if (isHttps && isEmbeddedInFrame()) {
    return {
      secure: true,
      sameSite: "None",
      partitioned: true,
    };
  }
  return {
    secure: isHttps,
    sameSite: "Lax",
  };
}

export function buildThemeCookie(
  theme: Theme,
  options: ThemeCookieOptions = {}
): string {
  const safeTheme: Theme = isTheme(theme) ? theme : DEFAULT_THEME;
  const maxAge =
    typeof options.maxAge === "number" &&
    Number.isFinite(options.maxAge) &&
    options.maxAge >= 0
      ? Math.floor(options.maxAge)
      : THEME_COOKIE_MAX_AGE;
  const path = options.path ?? "/";
  const sameSite = options.sameSite ?? "Lax";

  const parts = [
    `${THEME_COOKIE_NAME}=${safeTheme}`,
    `Path=${path}`,
    `Max-Age=${maxAge}`,
    `SameSite=${sameSite}`,
  ];

  if (options.secure) {
    parts.push("Secure");
  }

  if (options.partitioned && options.secure) {
    parts.push("Partitioned");
  }

  return parts.join("; ");
}

export function buildThemeInitScript(): string {
  return `(function(){try{var m=document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE_NAME}=(light|dark)(?:;|$)/);var t=m?m[1]:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.setAttribute('data-theme',t);if(!m){var e=false;try{e=window.self!==window.top;}catch(err){e=true;}var h=location.protocol==='https:';var f=h?(e?'; SameSite=None; Secure; Partitioned':'; SameSite=Lax; Secure'):'; SameSite=Lax';document.cookie='${THEME_COOKIE_NAME}='+t+'; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}'+f;}}catch(err){}})();`;
}
