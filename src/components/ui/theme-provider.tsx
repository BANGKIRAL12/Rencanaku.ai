"use client";

import * as React from "react";
import {
  buildThemeCookie,
  DEFAULT_THEME,
  getClientThemeCookieOptions,
  getNextTheme,
  parseTheme,
  THEME_COOKIE_NAME,
  type Theme,
} from "@/lib/theme";

interface ThemeContextValue {
  theme: Theme;
  setTheme: (nextTheme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = React.createContext<ThemeContextValue | null>(null);
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribeTheme(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);

  let observer: MutationObserver | null = null;
  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    observer = new MutationObserver(onStoreChange);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  }

  return () => {
    listeners.delete(onStoreChange);
    observer?.disconnect();
  };
}

function readClientTheme(fallback: Theme): Theme {
  if (typeof document === "undefined") {
    return fallback;
  }
  const attrTheme = parseTheme(
    document.documentElement.getAttribute("data-theme")
  );
  if (attrTheme) {
    return attrTheme;
  }
  const cookieMatch = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${THEME_COOKIE_NAME}=(light|dark)(?:;|$)`)
  );
  return parseTheme(cookieMatch?.[1]) ?? fallback;
}

function writeClientTheme(nextTheme: Theme): void {
  document.documentElement.setAttribute("data-theme", nextTheme);
  document.cookie = buildThemeCookie(nextTheme, getClientThemeCookieOptions());
  notifyListeners();
}

export function ThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: Theme;
  children: React.ReactNode;
}) {
  const getSnapshot = React.useCallback(
    () => readClientTheme(initialTheme),
    [initialTheme]
  );
  const getServerSnapshot = React.useCallback(
    () => initialTheme ?? DEFAULT_THEME,
    [initialTheme]
  );

  const theme = React.useSyncExternalStore(
    subscribeTheme,
    getSnapshot,
    getServerSnapshot
  );

  const setTheme = React.useCallback((nextTheme: Theme) => {
    writeClientTheme(nextTheme);
  }, []);

  const toggleTheme = React.useCallback(() => {
    const current = readClientTheme(initialTheme);
    writeClientTheme(getNextTheme(current));
  }, [initialTheme]);

  const contextValue = React.useMemo(
    () => ({ theme, setTheme, toggleTheme }),
    [theme, setTheme, toggleTheme]
  );

  return (
    <ThemeContext.Provider value={contextValue}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = React.useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme harus digunakan di dalam ThemeProvider.");
  }
  return ctx;
}
