import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const strictFrameHeaders = process.env.STRICT_FRAME_HEADERS === "1";

const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

const frameAncestors = strictFrameHeaders
  ? "frame-ancestors 'none'"
  : "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://ai.studio https://*.ai.studio https://*.run.app";

const contentSecurityPolicy = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  scriptSrc,
  "connect-src 'self'",
  frameAncestors,
].join("; ");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "no-referrer",
  },
  ...(strictFrameHeaders
    ? [
        {
          key: "X-Frame-Options",
          value: "DENY",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  allowedDevOrigins: [
    "**.run.app",
    "aistudio.google.com",
    "**.google.com",
    "**.googleusercontent.com",
    "ai.studio",
    "**.ai.studio",
    "localhost",
    "127.0.0.1",
  ],
  serverExternalPackages: ["better-sqlite3", "sharp", "@node-rs/argon2"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
