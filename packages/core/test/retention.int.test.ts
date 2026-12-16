import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import { purgeExpiredData } from '../src';
import { db } from './helpers';

// The real clock: only the backdated rows below are old enough, so other test files' data is safe.
const NOW = new Date();
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const tag = randomUUID().slice(0, 8);
let userId = '';

async function exists(table: string, where: ReturnType<typeof sql>) {
  const [r] = (await db.execute(
    sql`select count(*)::int as n from ${sql.identifier(table)} where ${where}`,
  )) as unknown as { n: number }[];
  return r!.n;
}

beforeAll(async () => {
  const [u] = (await db.execute(
    sql`select id from profiles where phone = '+919900000001'`,
  )) as unknown as { id: string }[];
  userId = u!.id;
  for (const [suffix, age, processed] of [
    ['old', 120, true],
    ['old-unprocessed', 120, false],
    ['new', 10, true],
  ] as const)
    await db.execute(sql`insert into webhook_events (source, event_id, signature_valid, payload, received_at, processed_at)
      values ('test', ${`${tag}-${suffix}`}, true, '{}', ${daysAgo(age)}::timestamptz,
              ${processed ? daysAgo(age) : null}::timestamptz)`);
  for (const [suffix, age, status] of [
    ['old', 200, 'sent'],
    ['old-queued', 200, 'queued'],
    ['new', 20, 'failed'],
  ] as const)
    await db.execute(sql`insert into notifications (user_id, channel, template_key, payload, to_address, status, created_at)
      values (${userId}, 'sms', ${`${tag}-${suffix}`}, '{}', '+919900000001', ${status}::notification_status,
              ${daysAgo(age)}::timestamptz)`);
  for (const [suffix, age] of [
    ['old', 120],
    ['new', 5],
  ] as const)
    await db.execute(sql`insert into carts (guest_token, updated_at, created_at)
      values (${`${tag}-${suffix}`}, ${daysAgo(age)}::timestamptz, ${daysAgo(age)}::timestamptz)`);
  await db.execute(sql`insert into auth_sessions (user_id, expires_at) values
    (${userId}, ${daysAgo(40)}::timestamptz), (${userId}, ${daysAgo(-10)}::timestamptz)`);
  await db.execute(sql`insert into rate_limits (key, window_start, count) values
    (${`${tag}:old`}, ${daysAgo(3)}::timestamptz, 1), (${`${tag}:new`}, ${NOW.toISOString()}::timestamptz, 1)`);
  await db.execute(sql`insert into push_tokens (user_id, token, platform, last_seen_at) values
    (${userId}, ${`${tag}-old`}, 'android', ${daysAgo(300)}::timestamptz),
    (${userId}, ${`${tag}-new`}, 'android', ${daysAgo(3)}::timestamptz)`);
});

describe('purgeExpiredData', () => {
  it('deletes only what is past its retention period', async () => {
    const r = await purgeExpiredData(db, { now: NOW });
    expect(r.webhookEvents).toBeGreaterThanOrEqual(1);

    expect(await exists('webhook_events', sql`event_id = ${`${tag}-old`}`)).toBe(0);
    expect(await exists('webhook_events', sql`event_id = ${`${tag}-old-unprocessed`}`)).toBe(1);
    expect(await exists('webhook_events', sql`event_id = ${`${tag}-new`}`)).toBe(1);

    expect(await exists('notifications', sql`template_key = ${`${tag}-old`}`)).toBe(0);
    expect(await exists('notifications', sql`template_key = ${`${tag}-old-queued`}`)).toBe(1);
    expect(await exists('notifications', sql`template_key = ${`${tag}-new`}`)).toBe(1);

    expect(await exists('carts', sql`guest_token = ${`${tag}-old`}`)).toBe(0);
    expect(await exists('carts', sql`guest_token = ${`${tag}-new`}`)).toBe(1);

    expect(
      await exists(
        'auth_sessions',
        sql`user_id = ${userId} and expires_at > ${NOW.toISOString()}::timestamptz`,
      ),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await exists(
        'auth_sessions',
        sql`user_id = ${userId} and expires_at < ${daysAgo(30)}::timestamptz`,
      ),
    ).toBe(0);

    expect(await exists('rate_limits', sql`key = ${`${tag}:old`}`)).toBe(0);
    expect(await exists('rate_limits', sql`key = ${`${tag}:new`}`)).toBe(1);

    expect(await exists('push_tokens', sql`token = ${`${tag}-old`}`)).toBe(0);
    expect(await exists('push_tokens', sql`token = ${`${tag}-new`}`)).toBe(1);
  });

  it('is idempotent', async () => {
    const r = await purgeExpiredData(db, { now: NOW });
    expect(r.webhookEvents + r.notifications + r.guestCarts + r.pushTokens).toBe(0);
  });
});
