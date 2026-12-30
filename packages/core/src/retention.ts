import { type Executor, sql, type SQL } from '@gk/db';

/**
 * Data retention (docs/DATA-RETENTION.md, D-102). Deletes operational data that has outlived
 * its purpose. Orders, invoices, payments, refunds, shipments, the stock ledger and the audit
 * log are kept: tax law needs them for 8 years, and the ledger is the source of stock levels.
 * Deletes run in batches so a long backlog never holds locks for long. Idempotent.
 */
export const RETENTION_DAYS = {
  /** Payload holds customer details; providers stop retrying within days. */
  webhookEvents: 90,
  /** Code check attempts (IP, actor): kept for fraud review. */
  verificationAttempts: 180,
  /** Sent, failed or skipped messages (phone or email in `to_address`). */
  notifications: 180,
  /** Sessions after they expired or were revoked. */
  authSessions: 30,
  /** Guest carts not touched since, with no checkout attempt. */
  guestCarts: 90,
  /** Devices that have not checked in. */
  pushTokens: 270,
  /** Search log (D-176): normalised words per day, no person; enough for a year-on-year view. */
  searchQueries: 400,
  /** Shopping funnel (D-192): anonymous session steps per day; a year-on-year view. */
  funnelEvents: 400,
  /** Short-lived rows: handoff codes, dev OTPs, rate-limit windows. */
  shortLived: 1,
} as const;

const BATCH = 5_000;
const MAX_BATCHES = 20;

export type RetentionResult = Record<keyof typeof TARGETS, number>;

const TARGETS = {
  webhookEvents: (cut: Cutoff) => sql`delete from webhook_events where id in (
      select id from webhook_events where received_at < ${cut('webhookEvents')}
        and processed_at is not null limit ${BATCH})`,
  verificationAttempts: (cut: Cutoff) => sql`delete from verification_attempts where id in (
      select id from verification_attempts where created_at < ${cut('verificationAttempts')}
      limit ${BATCH})`,
  notifications: (cut: Cutoff) => sql`delete from notifications where id in (
      select id from notifications where created_at < ${cut('notifications')}
        and status in ('sent', 'failed', 'skipped') limit ${BATCH})`,
  authSessions: (cut: Cutoff) => sql`delete from auth_sessions where id in (
      select id from auth_sessions
       where expires_at < ${cut('authSessions')} or revoked_at < ${cut('authSessions')}
       limit ${BATCH})`,
  guestCarts: (cut: Cutoff) => sql`delete from carts where id in (
      select c.id from carts c
       where c.user_id is null and c.updated_at < ${cut('guestCarts')}
         and not exists (select 1 from checkout_sessions cs where cs.cart_id = c.id)
       limit ${BATCH})`,
  pushTokens: (cut: Cutoff) => sql`delete from push_tokens where id in (
      select id from push_tokens where last_seen_at < ${cut('pushTokens')} limit ${BATCH})`,
  authHandoffs: (cut: Cutoff) => sql`delete from auth_handoffs where id in (
      select id from auth_handoffs where expires_at < ${cut('shortLived')} limit ${BATCH})`,
  devOtps: (cut: Cutoff) => sql`delete from dev_otps where ctid in (
      select ctid from dev_otps where expires_at < ${cut('shortLived')} limit ${BATCH})`,
  loginOtps: (cut: Cutoff) => sql`delete from login_otps where identifier in (
      select identifier from login_otps where expires_at < ${cut('shortLived')} limit ${BATCH})`,
  searchQueries: (cut: Cutoff) => sql`delete from search_queries where ctid in (
      select ctid from search_queries where day < (${cut('searchQueries')})::date limit ${BATCH})`,
  funnelEvents: (cut: Cutoff) => sql`delete from funnel_events where ctid in (
      select ctid from funnel_events where day < (${cut('funnelEvents')})::date limit ${BATCH})`,
  // Live tracking (D-205): normally removed when the drop ends; this sweeps any left behind.
  deliveryPositions: (cut: Cutoff) => sql`delete from delivery_positions where shipment_id in (
      select p.shipment_id from delivery_positions p join shipments s on s.id = p.shipment_id
       where p.updated_at < ${cut('shortLived')} or s.status <> 'out_for_delivery' limit ${BATCH})`,
  rateLimits: (cut: Cutoff) => sql`delete from rate_limits where ctid in (
      select ctid from rate_limits where window_start < ${cut('shortLived')} limit ${BATCH})`,
} satisfies Record<string, (cut: Cutoff) => SQL>;

type Cutoff = (k: keyof typeof RETENTION_DAYS) => SQL;

export async function purgeExpiredData(
  db: Executor,
  opts: { now?: Date } = {},
): Promise<RetentionResult> {
  const now = (opts.now ?? new Date()).getTime();
  const cut: Cutoff = (k) =>
    sql`${new Date(now - RETENTION_DAYS[k] * 86_400_000).toISOString()}::timestamptz`;
  const out = {} as RetentionResult;
  for (const [name, query] of Object.entries(TARGETS) as [
    keyof typeof TARGETS,
    (c: Cutoff) => SQL,
  ][]) {
    let total = 0;
    for (let i = 0; i < MAX_BATCHES; i++) {
      const r = (await db.execute(query(cut))) as unknown as { count: number };
      total += r.count;
      if (r.count < BATCH) break;
    }
    out[name] = total;
  }
  return out;
}
