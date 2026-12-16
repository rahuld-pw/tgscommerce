import { PgBoss } from 'pg-boss';
import type { FulfilmentDeps } from '@gk/core';
import type { Database } from '@gk/db';
import { childLogger } from '@gk/logger';
import { type JobContext, jobs } from './registry';

export const BUSINESS_TZ = 'Asia/Kolkata';

/**
 * Start pg-boss, create one queue per job, schedule them in IST and attach workers.
 * Returns a stop function for graceful shutdown.
 */
export async function startScheduler(opts: {
  connectionString: string;
  db: Database;
  fulfilment: () => FulfilmentDeps;
  notify: JobContext['notify'];
}): Promise<() => Promise<void>> {
  const log = childLogger({ component: 'scheduler' });
  const boss = new PgBoss({ connectionString: opts.connectionString, schema: 'pgboss' });
  boss.on('error', (err) => log.error({ err }, 'pg-boss error'));
  await boss.start();

  for (const job of jobs) {
    await boss.createQueue(job.name);
    await boss.schedule(job.name, job.cron, null, { tz: BUSINESS_TZ });
    await boss.work(job.name, async () => {
      const jobLog = log.child({ job: job.name });
      const started = Date.now();
      const result = await job.run({
        db: opts.db,
        log: jobLog,
        now: new Date(),
        fulfilment: opts.fulfilment,
        notify: opts.notify,
      });
      jobLog.info({ ms: Date.now() - started, result }, 'job finished');
    });
    log.info({ job: job.name, cron: job.cron }, 'job scheduled');
  }

  return () => boss.stop({ graceful: true, timeout: 20_000 });
}
