import { existsSync } from 'node:fs';
import { createDb } from '@gk/db';
import { startScheduler } from '@gk/jobs';
import { createNotifier } from '@gk/notifications';
import { createPayments } from '@gk/payments';
import { createShipping } from '@gk/shipping';
import { logger } from '@gk/logger';

/**
 * VPS worker: runs scheduled/background jobs with pg-boss. On Vercel the same jobs are
 * triggered by Vercel Cron hitting /api/v1/cron/<job> instead.
 */
const rootEnv = new URL('../../../.env', import.meta.url).pathname;
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// Error reporting only when SENTRY_DSN is set (D-101); events are scrubbed like the web's.
const sentry = process.env.SENTRY_DSN ? await import('@sentry/node') : null;
if (sentry) {
  const { scrubEvent } = await import('@gk/logger/scrub');
  sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    release: process.env.APP_VERSION || undefined,
    serverName: 'worker',
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] },
    beforeSend: (event) => scrubEvent(event),
  });
}

const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');

const handle = createDb(url, { max: 4 });
const pepper = process.env.CODE_PEPPER;
if (!pepper || pepper.length < 32) throw new Error('CODE_PEPPER (32+ chars) is required');
const sessionSecret = process.env.SESSION_SECRET ?? '';
let paymentsProvider: ReturnType<typeof createPayments> | undefined;
let shippingProviders: ReturnType<typeof createShipping> | undefined;
let notifier: ReturnType<typeof createNotifier> | undefined;
const stop = await startScheduler({
  connectionString: url,
  db: handle.db,
  fulfilment: () => ({
    db: handle.db,
    payments: (paymentsProvider ??= createPayments({
      ...process.env,
      SESSION_SECRET: sessionSecret,
    })),
    pepper,
    shipping: (shippingProviders ??= createShipping({
      ...process.env,
      SESSION_SECRET: sessionSecret,
    })),
  }),
  notify: () => ({
    notifier: (notifier ??= createNotifier(process.env)),
    pepper,
    appUrl: process.env.APP_URL ?? 'http://localhost:3000',
  }),
  onError: (err, job) => sentry?.captureException(err, { tags: { job: job ?? 'pg-boss' } }),
});
logger.info('worker started');

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'worker stopping');
    await stop();
    await handle.close();
    await sentry?.close(2_000);
    process.exit(0);
  });
}
