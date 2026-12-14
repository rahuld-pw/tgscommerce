import { existsSync } from 'node:fs';
import { createDb } from '@gk/db';
import { startScheduler } from '@gk/jobs';
import { logger } from '@gk/logger';

/**
 * VPS worker: runs scheduled/background jobs with pg-boss. On Vercel the same jobs are
 * triggered by Vercel Cron hitting /api/v1/cron/<job> instead (Phase 3).
 */
const rootEnv = new URL('../../../.env', import.meta.url).pathname;
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');

const handle = createDb(url, { max: 4 });
const stop = await startScheduler({ connectionString: url, db: handle.db });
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
