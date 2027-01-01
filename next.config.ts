/**
 * @file next.config.ts
 * @description Next.js 16 configuration with defense-in-depth security headers,
 *              Sanity CDN remote image optimization patterns, and Sass global design tokens.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import type { NextConfig } from "next";
import path from "node:path";
import { validateEnv } from "./src/app/lib/env";

// Stop a Vercel production build before it can publish a login page with missing public configuration.
if (process.env.VERCEL_ENV === "production") {
  validateEnv();
}

/**
 * Resolves an optional workspace-relative Next.js build output directory for
 * isolated tool runs (such as Playwright E2E) while forcing Vercel deployments
 * to keep the standard `.next` output path.
 */
function resolveDistDir(): string | undefined {
  if (process.env.VERCEL) {
    return undefined;
  }

  const candidate = process.env.NEXT_DIST_DIR?.trim();
  if (!candidate) {
    return undefined;
  }

  if (
    path.isAbsolute(candidate) ||
    path.win32.isAbsolute(candidate) ||
    /^[A-Za-z]:/.test(candidate)
  ) {
    throw new Error(
      `Invalid NEXT_DIST_DIR "${candidate}": must be a relative workspace directory.`
    );
  }

  const normalized = path.posix.normalize(candidate.replace(/\\/g, "/"));
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0 || segments[0] === "." || segments.includes("..")) {
    throw new Error(
      `Invalid NEXT_DIST_DIR "${candidate}": path traversal or root references are not permitted.`
    );
  }

  return normalized;
}

const distDir = resolveDistDir();

/**
 * Enterprise Defense-in-Depth Security Headers.
 * Enforces strict CSP, anti-clickjacking frame denial, TLS transport security,
 * MIME-sniffing prevention, and privacy-preserving referrer policies.
 */
const baseCspDirectives = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.sanity.io",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https://cdn.sanity.io https://*.supabase.co https://images.unsplash.com",
  "media-src 'self' blob: data: https://*.amazonaws.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.supabase.co https://*.sanity.io wss://*.supabase.co",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
];

const securityHeaders = [
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: baseCspDirectives.join("; "),
  },
];

/**
 * Route-scoped override headers for Client Hub, Works, Moderation Inbox, and My Desk:
 * preserves anti-clickjacking (`X-Frame-Options: DENY`, `frame-ancestors 'none'`) while
 * permitting first-party voice note capture (`microphone=(self)`), private Supabase media playback,
 * and embedded Google Drive previews (`frame-src`).
 */
const hubScopedSecurityHeaders = [
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(self), geolocation=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.sanity.io",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data: https://cdn.sanity.io https://*.supabase.co https://images.unsplash.com",
      "media-src 'self' blob: data: https://*.amazonaws.com https://*.supabase.co",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co https://*.sanity.io wss://*.supabase.co",
      "frame-src 'self' https://drive.google.com https://docs.google.com",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
    ].join("; "),
  },
];

const isProductionBuild =
  process.argv.includes("build") || process.env.npm_lifecycle_event === "build";

const nextConfig: NextConfig = {
  // The managed preview browses the dev server through a *.vercel.run proxy
  // host; without this allowance Next blocks cross-origin dev asset requests
  // from that host and React never hydrates, so sign-in appears dead.
  allowedDevOrigins: ["*.vercel.run"],
  ...(distDir ? { distDir } : {}),
  ...(isProductionBuild || Boolean(distDir)
    ? {
        // Isolate production builds and isolated distDir sessions (e.g. `.next-e2e`) from transient dev types and `tsconfig.json` auto-rewrites
        typescript: {
          tsconfigPath: "./tsconfig.typecheck.json",
        },
      }
    : {}),
  experimental: {
    optimizePackageImports: ["lucide-react", "framer-motion", "gsap"],
    // Prevent Turbopack persistent dev LSM cache from cross-contaminating CSS Modules with globals.css Preflight selectors
    turbopackFileSystemCacheForDev: false,
  },
  images: {
    qualities: [75, 82],
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
        pathname: "/images/**",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
  async redirects() {
    return [
      {
        source: "/work",
        destination: "/works",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/hub",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/hub/:path*",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/admin/works",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/admin/works/:path*",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/admin/hub-inbox",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/admin/hub-inbox/:path*",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/admin/my-desk",
        headers: hubScopedSecurityHeaders,
      },
      {
        source: "/admin/my-desk/:path*",
        headers: hubScopedSecurityHeaders,
      },
    ];
  },
};

export default nextConfig;
