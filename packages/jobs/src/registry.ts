import type { Database } from '@gk/db';
import { sql } from '@gk/db';
import type { Logger } from '@gk/logger';

export interface JobContext {
  db: Database;
  log: Logger;
  now: Date;
}

export interface JobDefinition {
  /** Queue name, also the path segment of the cron route (/api/v1/cron/<name>). */
  name: string;
  /** 5-field cron, evaluated in Asia/Kolkata. */
  cron: string;
  description: string;
  run: (ctx: JobContext) => Promise<Record<string, unknown> | void>;
}

/**
 * All scheduled jobs. Phase 3 adds reservation expiry, Phase 7 tracking polls, Phase 9 the
 * notification outbox. Keep handlers idempotent: they may run twice (cron + retry).
 */
export const jobs: JobDefinition[] = [
  {
    name: 'system-heartbeat',
    cron: '*/5 * * * *',
    description: 'Proves the scheduler is alive; prunes expired rate-limit windows.',
    async run({ db }) {
      const deleted = await db.execute(
        sql`delete from rate_limits where window_start < now() - interval '1 day'`,
      );
      return { prunedRateLimits: deleted.count };
    },
  },
];

export function findJob(name: string): JobDefinition | undefined {
  return jobs.find((j) => j.name === name);
}
