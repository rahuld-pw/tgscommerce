import { existsSync } from 'node:fs';
import type { NextConfig } from 'next';

// One .env at the repo root serves every app and package. Node's loader never overrides
// variables that are already set, so real env vars (Vercel, VPS) always win.
const rootEnv = new URL('../../.env', import.meta.url).pathname;
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const dev = process.env.NODE_ENV === 'development';

/**
 * Content Security Policy (DECISIONS D-098). Scripts only from us and Razorpay Checkout; no
 * framing of our pages; images from us or any https origin (catalogue images live in the
 * storage bucket, whose host differs per environment). Next.js needs inline scripts for its
 * bootstrap ('unsafe-inline' without nonces keeps pages statically cacheable), and eval in dev.
 */
// Live tracking map tiles (D-205): OpenFreeMap unless NEXT_PUBLIC_MAP_STYLE_URL points elsewhere.
const mapOrigin = new URL(
  process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty',
).origin;

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://checkout.razorpay.com${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' https://*.razorpay.com ${mapOrigin}${dev ? ' ws:' : ''}`,
  // MapLibre runs its tile workers from blob: URLs.
  "worker-src 'self' blob:",
  // OpenStreetMap embeds on store pages (D-188).
  'frame-src https://api.razorpay.com https://checkout.razorpay.com https://www.openstreetmap.org',
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

/**
 * Catalogue images go through the Next.js optimizer (D-100): local storage under /api/v1/media,
 * or the Supabase public bucket. Keys are unique per upload, so optimised copies can be cached
 * for a long time. IMAGE_OPTIMIZATION=off (read at build time) serves the originals, e.g. when
 * a CDN in front already resizes them or the host's optimizer quota is a concern.
 */
const supabaseHost = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL) : null;
const images: NextConfig['images'] = {
  unoptimized: process.env.IMAGE_OPTIMIZATION === 'off',
  formats: ['image/avif', 'image/webp'],
  deviceSizes: [360, 640, 828, 1080, 1280, 1920],
  imageSizes: [64, 96, 128, 256, 384],
  minimumCacheTTL: 31 * 86_400,
  localPatterns: [{ pathname: '/api/v1/media/**' }],
  remotePatterns: supabaseHost
    ? [
        {
          protocol: supabaseHost.protocol.replace(':', '') as 'http' | 'https',
          hostname: supabaseHost.hostname,
          pathname: '/storage/v1/object/public/**',
        },
      ]
    : [],
};

const nextConfig: NextConfig = {
  // Same build runs on Vercel and in Docker on the VPS (deploy/vps).
  output: 'standalone',
  // CSV uploads (catalogue, pincodes) post through server actions; Vercel caps bodies at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: '4mb' } },
  outputFileTracingRoot: new URL('../../', import.meta.url).pathname,
  transpilePackages: [
    '@gk/ui',
    '@gk/i18n',
    '@gk/ui-tokens',
    '@gk/validators',
    '@gk/auth',
    '@gk/db',
    '@gk/logger',
    '@gk/core',
    '@gk/geo',
    '@gk/storage',
    '@gk/pricing',
    '@gk/jobs',
    '@gk/payments',
    '@gk/documents',
    '@gk/shipping',
    '@gk/notifications',
  ],
  serverExternalPackages: ['pino', 'postgres', 'nodemailer', 'web-push'],
  poweredByHeader: false,
  images,
  typedRoutes: true,
  async headers() {
    return [
      {
        // The service worker must never be served stale, or a fix would take days to arrive.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, max-age=0, must-revalidate' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          ...(dev
            ? []
            : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]),
        ],
      },
    ];
  },
};

export default nextConfig;
