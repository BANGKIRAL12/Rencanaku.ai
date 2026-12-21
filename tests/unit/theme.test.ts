import { describe, expect, it } from "vitest";
import {
  buildThemeCookie,
  buildThemeInitScript,
  DEFAULT_THEME,
  getNextTheme,
  parseTheme,
  resolveTheme,
  THEME_COOKIE_MAX_AGE,
  THEME_COOKIE_NAME,
} from "@/lib/theme";

describe("theme helpers", () => {
  it("parses valid theme values and rejects invalid ones", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme(" DARK ")).toBe("dark");
    expect(parseTheme("system")).toBeNull();
    expect(parseTheme("")).toBeNull();
    expect(parseTheme(undefined)).toBeNull();
    expect(parseTheme(123)).toBeNull();
  });

  it("resolves fallback theme when cookie value is missing or invalid", () => {
    expect(resolveTheme("dark")).toBe("dark");
    expect(resolveTheme("invalid")).toBe(DEFAULT_THEME);
    expect(resolveTheme(null, "dark")).toBe("dark");
  });

  it("toggles between light and dark", () => {
    expect(getNextTheme("light")).toBe("dark");
    expect(getNextTheme("dark")).toBe("light");
  });

  it("builds a standard theme cookie string", () => {
    expect(buildThemeCookie("dark")).toBe(
      `${THEME_COOKIE_NAME}=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`
    );
  });

  it("supports secure flag and custom cookie attributes", () => {
    expect(
      buildThemeCookie("light", {
        secure: true,
        maxAge: 3600,
        path: "/",
        sameSite: "Strict",
      })
    ).toBe(`${THEME_COOKIE_NAME}=light; Path=/; Max-Age=3600; SameSite=Strict; Secure`);
  });

  it("generates inline init script referencing cookie, prefers-color-scheme, and data-theme", () => {
    const script = buildThemeInitScript();
    expect(script).toContain(THEME_COOKIE_NAME);
    expect(script).toContain("prefers-color-scheme: dark");
    expect(script).toContain("data-theme");
    expect(script).toContain(`Max-Age=${THEME_COOKIE_MAX_AGE}`);
    expect(script).toContain("SameSite=Lax");
  });

  it("executes init script properly when cookie is absent and prefers dark", () => {
    const script = buildThemeInitScript();
    let writtenCookie = "";
    const attributes = new Map<string, string>();
    const fakeDocument = {
      get cookie() {
        return writtenCookie;
      },
      set cookie(value: string) {
        writtenCookie = value;
      },
      documentElement: {
        setAttribute(name: string, value: string) {
          attributes.set(name, value);
        },
      },
    };
    const fakeWindow = {
      matchMedia: (query: string) => ({
        matches: query === "(prefers-color-scheme: dark)",
      }),
    };
    const fakeLocation = { protocol: "https:" };

    const runner = new Function("document", "window", "location", script);
    runner(fakeDocument, fakeWindow, fakeLocation);

    expect(attributes.get("data-theme")).toBe("dark");
    expect(writtenCookie).toBe(
      `${THEME_COOKIE_NAME}=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax; Secure`
    );
  });

  it("preserves existing cookie theme in init script without rewriting cookie", () => {
    const script = buildThemeInitScript();
    let writes = 0;
    const attributes = new Map<string, string>();
    const fakeDocument = {
      get cookie() {
        return `${THEME_COOKIE_NAME}=light`;
      },
      set cookie(_value: string) {
        writes += 1;
      },
      documentElement: {
        setAttribute(name: string, value: string) {
          attributes.set(name, value);
        },
      },
    };
    const fakeWindow = {
      matchMedia: () => ({ matches: true }),
    };
    const fakeLocation = { protocol: "http:" };

    const runner = new Function("document", "window", "location", script);
    runner(fakeDocument, fakeWindow, fakeLocation);

    expect(attributes.get("data-theme")).toBe("light");
    expect(writes).toBe(0);
  });

  it("supports Partitioned attribute only when Secure is enabled", () => {
    expect(
      buildThemeCookie("dark", {
        secure: true,
        sameSite: "None",
        partitioned: true,
      })
    ).toBe(
      `${THEME_COOKIE_NAME}=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=None; Secure; Partitioned`
    );
    expect(
      buildThemeCookie("dark", {
        secure: false,
        sameSite: "Lax",
        partitioned: true,
      })
    ).toBe(
      `${THEME_COOKIE_NAME}=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`
    );
  });

  it("uses SameSite=None; Secure; Partitioned in init script when inside HTTPS iframe", () => {
    const script = buildThemeInitScript();
    let writtenCookie = "";
    const attributes = new Map<string, string>();
    const fakeDocument = {
      get cookie() {
        return writtenCookie;
      },
      set cookie(value: string) {
        writtenCookie = value;
      },
      documentElement: {
        setAttribute(name: string, value: string) {
          attributes.set(name, value);
        },
      },
    };
    const fakeWindow = {
      self: {},
      top: {},
      matchMedia: () => ({ matches: true }),
    };
    const fakeLocation = { protocol: "https:" };

    const runner = new Function("document", "window", "location", script);
    runner(fakeDocument, fakeWindow, fakeLocation);

    expect(attributes.get("data-theme")).toBe("dark");
    expect(writtenCookie).toBe(
      `${THEME_COOKIE_NAME}=dark; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=None; Secure; Partitioned`
    );
  });
});
