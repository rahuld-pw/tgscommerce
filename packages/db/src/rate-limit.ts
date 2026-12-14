import { sql } from 'drizzle-orm';
import type { Executor } from './client';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  /** Seconds until the window resets. */
  retryAfter: number;
}

/**
 * Fixed-window counter in Postgres (works on Vercel and VPS without Redis). Atomic: a single
 * upsert both resets an expired window and increments.
 */
export async function rateLimit(
  db: Executor,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const rows = await db.execute<{ count: number; window_start: Date | string }>(sql`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds}) then now() else rate_limits.window_start end
    returning count, window_start`);
  const row = rows[0];
  if (!row) throw new Error('rate limit upsert returned no row');
  const started = new Date(row.window_start).getTime();
  const retryAfter = Math.max(0, Math.ceil((started + windowSeconds * 1000 - Date.now()) / 1000));
  return { allowed: row.count <= limit, count: row.count, retryAfter };
}

/** Read a counter without incrementing (for "count only failures" limits). */
export async function rateLimitStatus(
  db: Executor,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const rows = await db.execute<{ count: number; window_start: Date | string }>(sql`
    select count, window_start from rate_limits
    where key = ${key} and window_start >= now() - make_interval(secs => ${windowSeconds})`);
  const row = rows[0];
  if (!row) return { allowed: true, count: 0, retryAfter: 0 };
  const started = new Date(row.window_start).getTime();
  const retryAfter = Math.max(0, Math.ceil((started + windowSeconds * 1000 - Date.now()) / 1000));
  return { allowed: row.count < limit, count: row.count, retryAfter };
}
