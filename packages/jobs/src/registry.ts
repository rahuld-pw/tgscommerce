import {
  linkedChannels,
  runBackorderFill,
  runPaymentCheck,
  runCartReminders,
  runMessageCampaigns,
  runBirthdayTreats,
  runStockAlerts,
  runWishlistOffers,
  expirePickups,
  expireExchanges,
  expirePacks,
  expireReservations,
  pollCourierTracking,
  purgeExpiredData,
  reconcileInventory,
  retryRefunds,
  runRefillReminders,
  sendOutbox,
  type FulfilmentDeps,
  type SendOptions,
} from '@gk/core';
import type { Database } from '@gk/db';
import { sql } from '@gk/db';
import type { Logger } from '@gk/logger';

export interface JobContext {
  db: Database;
  log: Logger;
  now: Date;
  /** Payments provider + code pepper for jobs that move orders or money (built lazily by the host). */
  fulfilment: () => FulfilmentDeps;
  /** Notification providers, code pepper and public URL for the outbox sender (built lazily). */
  notify: () => Pick<SendOptions, 'notifier' | 'pepper' | 'appUrl'>;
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
 * All scheduled jobs.
 * Keep handlers idempotent: they may run twice (cron + retry).
 */
export const jobs: JobDefinition[] = [
  {
    name: 'system-heartbeat',
    cron: '*/5 * * * *',
    description:
      'Proves the scheduler is alive (pings HEARTBEAT_URL if set); prunes expired rate-limit windows.',
    async run({ db, log }) {
      const deleted = await db.execute(
        sql`delete from rate_limits where window_start < now() - interval '1 day'`,
      );
      // Dead-man's switch for uptime monitoring (healthchecks.io style): a missed ping alerts.
      const url = process.env.HEARTBEAT_URL;
      let pinged = false;
      if (url) {
        try {
          pinged = (await fetch(url, { signal: AbortSignal.timeout(5_000) })).ok;
        } catch (err) {
          log.warn({ err }, 'heartbeat ping failed');
        }
      }
      return { prunedRateLimits: deleted.count, pinged };
    },
  },
  {
    name: 'reservation-expiry',
    cron: '* * * * *',
    description: 'Releases stock held by unpaid checkouts past their expiry (SPEC §6).',
    async run({ db, now, log }) {
      const res = await expireReservations(db, { now });
      if (res.expired) log.info(res, 'reservations expired');
      return res;
    },
  },
  {
    name: 'inventory-reconcile',
    cron: '30 2 * * *',
    description: 'Nightly check that stock levels match the ledger and in-transit transfers.',
    async run({ db, log }) {
      const res = await reconcileInventory(db);
      if (res.ledgerMismatches || res.inTransitMismatches) {
        log.error(res, 'inventory levels do not reconcile; run the admin check');
      }
      return { ...res };
    },
  },
  {
    name: 'pickup-expiry',
    cron: '15 * * * *',
    description:
      'Reminds customers a day before a pickup window closes; cancels and refunds uncollected pickups (D-074).',
    async run({ fulfilment, now, log }) {
      const res = await expirePickups(fulfilment(), { now });
      // Size exchanges not completed in time free the held size too (D-167).
      const exchanges = await expireExchanges(fulfilment().db, now);
      // Packed pre-order bags past their hold go back on the shelf (D-170).
      const packs = await expirePacks(fulfilment().db, now);
      if (res.expired || res.reminded || exchanges || packs)
        log.info({ ...res, exchanges, packs }, 'pickups processed');
      return { ...res, exchanges, packs };
    },
  },
  {
    name: 'refund-retry',
    cron: '*/10 * * * *',
    description: 'Sends pending refunds to the payment provider again, with backoff (D-070).',
    async run({ fulfilment, now, log }) {
      const res = await retryRefunds(fulfilment(), { now });
      if (res.tried) log.info(res, 'refunds retried');
      return res;
    },
  },
  {
    name: 'courier-tracking',
    cron: '40 */3 * * *',
    description:
      'Polls courier providers for active shipments that no webhook updated in 2.5 h (D-082).',
    async run({ fulfilment, now, log }) {
      const deps = fulfilment();
      if (!deps.shipping) return { skipped: 'no shipping providers' };
      const res = await pollCourierTracking(deps, { now });
      if (res.checked) log.info(res, 'courier tracking polled');
      return res;
    },
  },
  {
    name: 'notifications-send',
    cron: '* * * * *',
    description:
      'Delivers due outbox messages (SMS, WhatsApp, email, push) with retries and backoff (D-093).',
    async run({ db, notify, now, log }) {
      const res = await sendOutbox(db, { ...notify(), now, limit: 200 });
      if (res.claimed) log.info(res, 'notifications sent');
      return { ...res };
    },
  },
  {
    name: 'data-retention',
    cron: '40 3 * * *',
    description:
      'Deletes operational data past its retention period: webhooks, old messages, sessions, guest carts (D-102).',
    async run({ db, now, log }) {
      const res = await purgeExpiredData(db, { now });
      log.info(res, 'retention purge done');
      return res;
    },
  },
  {
    name: 'refill-reminders',
    cron: '5 10 * * *',
    description:
      'Sends scheduled mid-year refill reminders that are due, once each, to matching parents (D-133).',
    async run({ db, now, log }) {
      const res = await runRefillReminders(db, { now });
      if (res.reminders) log.info(res, 'refill reminders queued');
      return res;
    },
  },
  {
    name: 'stock-alerts',
    cron: '5,35 * * * *',
    description:
      'Tells customers waiting for a sold-out item that it is in stock again for their pincode, once per alert (D-168).',
    async run({ db, now, log, notify }) {
      const res = await runStockAlerts(db, { now });
      if (!res.notified) return res;
      // Send now: on Vercel Hobby the outbox job runs only once a day.
      const sent = await sendOutbox(db, { ...notify(), limit: 200 });
      log.info({ ...res, sent }, 'stock alerts sent');
      return { ...res, sent: sent.sent };
    },
  },
  {
    name: 'wishlist-offers',
    cron: '10 18 * * *',
    description:
      'Tells parents once per offer when a product they saved is on offer (marketing consent applies, D-181).',
    async run({ db, now, log, notify }) {
      const res = await runWishlistOffers(db, { now });
      if (!res.users) return res;
      const sent = await sendOutbox(db, { ...notify(), limit: 200 });
      log.info({ ...res, sent }, 'wishlist offers queued');
      return { ...res, sent: sent.sent };
    },
  },
  {
    name: 'birthday-treats',
    cron: '5 8 * * *',
    description:
      'Makes a one-use coupon for each child whose birthday is today (IST) and tells the parent, once a year per child (D-190).',
    async run({ db, now, log, notify }) {
      const res = await runBirthdayTreats(db, { now });
      if (!res.treats) return res;
      const sent = await sendOutbox(db, { ...notify(), limit: 200 });
      log.info({ ...res, sent }, 'birthday treats made');
      return { ...res, sent: sent.sent };
    },
  },
  {
    name: 'campaign-send',
    cron: '10 * * * *',
    description:
      'Sends campaigns that are due to the customers in their group who agreed to marketing, once each (D-189).',
    async run({ db, now, log, notify }) {
      const deps = notify();
      const res = await runMessageCampaigns(db, { now, linked: linkedChannels(deps.notifier) });
      if (!res.queued) return res;
      const sent = await sendOutbox(db, { ...deps, limit: 200 });
      log.info({ ...res, sent }, 'campaigns queued');
      return { ...res, sent: sent.sent };
    },
  },
  {
    name: 'cart-reminders',
    cron: '25 * * * *',
    description:
      'Reminds signed-in shoppers of a cart left unchanged, once per change, on the channels an admin switched on that have a linked provider (D-157).',
    async run({ db, now, log, notify }) {
      const deps = notify();
      const res = await runCartReminders(db, { now, linked: linkedChannels(deps.notifier) });
      if (!res.reminders) return res;
      // Send now: on Vercel Hobby the outbox job runs only once a day.
      const sent = await sendOutbox(db, { ...deps, limit: 100 });
      log.info({ ...res, sent }, 'cart reminders queued');
      return { ...res, sent: sent.sent };
    },
  },
  {
    name: 'backorder-fill',
    cron: '10 * * * *',
    description:
      'Reserves free stock for back-ordered shipments, oldest first, and confirms those now complete (D-160). Receipts do this at once; this catches stock that came back another way.',
    async run({ db, now, log, notify }) {
      const res = await runBackorderFill(db, { now });
      if (!res.confirmed.length) return { units: res.units, confirmed: 0 };
      const sent = await sendOutbox(db, { ...notify(), limit: 100 });
      log.info({ units: res.units, confirmed: res.confirmed.length }, 'back-orders filled');
      return { units: res.units, confirmed: res.confirmed.length, sent: sent.sent };
    },
  },
  {
    name: 'payment-check',
    cron: '20 7 * * *',
    description:
      "Compares yesterday's payments and refunds with the payment provider's records and checks our own totals add up (D-161). Results on Admin → Payment check.",
    async run({ db, fulfilment, now, log }) {
      const r = await runPaymentCheck(db, { provider: fulfilment().payments, now });
      if (r.status !== 'ok')
        log.warn({ id: r.id, status: r.status, issues: r.issueCount }, 'payment check');
      return { status: r.status, issues: r.issueCount, providerChecked: r.providerChecked };
    },
  },
];

export function findJob(name: string): JobDefinition | undefined {
  return jobs.find((j) => j.name === name);
}
