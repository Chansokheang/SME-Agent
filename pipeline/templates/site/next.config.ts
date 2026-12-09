import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";
// Stackee's preview shows the website inside its own window, so framing is only refused outside it.
const inPreview = process.env.STACKEE_PREVIEW === "1";

// Content Security Policy: where the website may load scripts, styles, images and data from.
// Add a host here (never a wildcard like "*") when the plan embeds something from elsewhere,
// e.g. frame-src https://www.youtube-nocookie.com for a video, or a payment provider's script.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "media-src 'self' blob: https:",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(inPreview ? [] : ["frame-ancestors 'none'"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(inPreview ? [] : [{ key: "X-Frame-Options", value: "DENY" }]),
  ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig: NextConfig = {
  // The self-test and the production build use their own folders, so the live preview (.next) keeps working.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // No Next.js dev badge: it covers the website in Stackee's preview.
  devIndicators: false,
  // Don't advertise the framework in every answer.
  poweredByHeader: false,
  images: {
    // Sample photos chosen in the plan come from these hosts until the owner's own photos replace them.
    remotePatterns: [
      { protocol: "https", hostname: "**.staticflickr.com" },
      { protocol: "https", hostname: "images.rawpixel.com" },
      { protocol: "https", hostname: "picsum.photos" },
    ],
  },
  // Security headers on every page and file (keep them; the end-of-step check looks for them).
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  experimental: {
    // Server actions (forms) only accept requests from the website's own address (CSRF protection).
    serverActions: { bodySizeLimit: "2mb" },
  },
};

export default nextConfig;
