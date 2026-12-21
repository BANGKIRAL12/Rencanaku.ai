import type { Metadata } from "next";
import { cookies } from "next/headers";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { ThemeProvider } from "@/components/ui/theme-provider";
import { ToastProvider } from "@/components/ui/toast";
import { STRINGS } from "@/lib/strings";
import {
  buildThemeInitScript,
  DEFAULT_THEME,
  parseTheme,
  THEME_COOKIE_NAME,
} from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: STRINGS.app.name,
  description: STRINGS.app.description,
  openGraph: {
    title: STRINGS.app.name,
    description: STRINGS.app.description,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: STRINGS.app.name,
    description: STRINGS.app.description,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const cookieTheme = parseTheme(cookieStore.get(THEME_COOKIE_NAME)?.value);
  const initialTheme = cookieTheme ?? DEFAULT_THEME;

  return (
    <html
      lang="id"
      data-theme={initialTheme}
      suppressHydrationWarning={!cookieTheme}
      className={`${GeistSans.variable} ${GeistMono.variable}`}
    >
      <head>
        {!cookieTheme ? (
          <script
            dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }}
          />
        ) : null}
      </head>
      <body className="min-h-screen bg-background font-sans text-text antialiased">
        <ThemeProvider initialTheme={initialTheme}>
          <ToastProvider>{children}</ToastProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
