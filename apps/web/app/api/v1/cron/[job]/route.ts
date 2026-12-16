import { timingSafeEqual } from 'node:crypto';
import { findJob } from '@gk/jobs/registry';
import { logger } from '@gk/logger';
import { apiError } from '@/server/api';
import { db } from '@/server/db';
import { env } from '@/server/env';
import { fulfilmentDeps } from '@/server/fulfilment';
import { notifyDeps } from '@/server/services';
import { reportError } from '@/server/report-error';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorised(req: Request): boolean {
  const header = req.headers.get('authorization') ?? '';
  const expected = `Bearer ${env().CRON_SECRET}`;
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Scheduled jobs on hosts without a worker process (Vercel Cron sends GET with
 * `Authorization: Bearer $CRON_SECRET`). On the VPS the worker runs the same jobs via pg-boss.
 */
async function run(req: Request, ctx: RouteContext<'/api/v1/cron/[job]'>) {
  if (!authorised(req)) return apiError(401, 'unauthorized');
  const { job: name } = await ctx.params;
  const job = findJob(name);
  if (!job) return apiError(404, 'not_found', 'unknown job');
  const log = logger.child({ job: job.name, via: 'cron-route' });
  const started = Date.now();
  try {
    const [fx, notify] = await Promise.all([fulfilmentDeps(), notifyDeps()]);
    const result = await job.run({
      db: db(),
      log,
      now: new Date(),
      fulfilment: () => fx,
      notify: () => notify,
    });
    log.info({ ms: Date.now() - started, result }, 'job finished');
    return Response.json({ job: job.name, ok: true, result: result ?? null });
  } catch (err) {
    log.error({ err }, 'job failed');
    await reportError(err, { job: job.name });
    return apiError(500, 'job_failed');
  }
}

export const GET = run;
export const POST = run;
