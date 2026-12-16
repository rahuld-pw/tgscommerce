import { existsSync } from 'node:fs';
import type { NextConfig } from 'next';

// One .env at the repo root serves every app and package. Node's loader never overrides
// variables that are already set, so real env vars (Vercel, VPS) always win.
const rootEnv = new URL('../../.env', import.meta.url).pathname;
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // Same build runs on Vercel and in Docker on the VPS (deploy/vps).
  output: 'standalone',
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
  serverExternalPackages: ['pino', 'postgres', 'nodemailer'],
  poweredByHeader: false,
  typedRoutes: true,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
        ],
      },
    ];
  },
};

export default nextConfig;
