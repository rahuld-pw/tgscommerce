# @gk/jobs

Background jobs on pg-boss (Postgres-backed, no Redis). Job handlers are plain functions so they run both in the VPS worker (`apps/worker`) and from the cron route `/api/v1/cron/<job>` (`Authorization: Bearer $CRON_SECRET`, GET or POST), which Vercel Cron calls.

| Job                   | Schedule (IST) | What it does                                                                 |
| --------------------- | -------------- | ---------------------------------------------------------------------------- |
| `system-heartbeat`    | every 5 min    | Proves the scheduler is alive; prunes old rate-limit windows.                |
| `reservation-expiry`  | every minute   | Releases stock held by unpaid checkouts past `expires_at`.                   |
| `inventory-reconcile` | 02:30 daily    | Checks levels against the ledger and in-transit transfers (logs).            |
| `pickup-expiry`       | hourly at :15  | Reminds about pickups closing within 24 h; cancels and refunds expired ones. |
| `refund-retry`        | every 10 min   | Resends pending/failed provider refunds whose backoff has passed.            |
| `courier-tracking`    | every 3 h, :40 | Polls courier providers for active shipments no webhook updated in 2.5 h.    |
| `notifications-send`  | every minute   | Delivers due outbox messages (SMS, WhatsApp, email, push) with backoff.      |

Add a job: append a `JobDefinition` to `src/registry.ts`. Handlers must be idempotent. Jobs that move orders or money call `ctx.fulfilment()` for payments, pepper and courier providers (the host builds them; `courier-tracking` skips when no providers are set). The outbox sender uses `ctx.notify()` (providers, pepper, app URL). Web code imports `@gk/jobs/registry` (no pg-boss in the bundle).
