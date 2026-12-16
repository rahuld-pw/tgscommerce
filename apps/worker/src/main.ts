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
    process.exit(0);
  });
}
