import { defineConfig, devices } from '@playwright/test';

/**
 * E2E against a production build + the seeded dev database (pnpm db:migrate && pnpm db:seed).
 * Fake auth with FAKE_OTP_CODE is enabled explicitly for the test server only.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:3100', trace: 'off' },
  projects: [
    // Each project gets its own client IP (X-Real-IP, as the proxy sends it), so per-IP login
    // limits apply per project instead of to the whole suite.
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], extraHTTPHeaders: { 'x-real-ip': '198.51.100.1' } },
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 7'], extraHTTPHeaders: { 'x-real-ip': '198.51.100.2' } },
    },
  ],
  webServer: {
    command: 'pnpm exec next start --port 3100',
    url: 'http://localhost:3100/api/health',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: { FAKE_AUTH_ALLOW_IN_PRODUCTION: 'true', AUTH_PROVIDER: 'fake', FAKE_OTP_CODE: '123456' },
  },
});
