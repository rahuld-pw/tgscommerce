# @gk/jobs

Background jobs on pg-boss (Postgres-backed, no Redis). Job handlers are plain functions so they run both in the VPS worker (`apps/worker`) and from the cron route `/api/v1/cron/<job>` (`Authorization: Bearer $CRON_SECRET`, GET or POST), which Vercel Cron calls.

| Job                   | Schedule (IST) | What it does                                                      |
| --------------------- | -------------- | ----------------------------------------------------------------- |
| `system-heartbeat`    | every 5 min    | Proves the scheduler is alive; prunes old rate-limit windows.     |
| `reservation-expiry`  | every minute   | Releases stock held by unpaid checkouts past `expires_at`.        |
| `inventory-reconcile` | 02:30 daily    | Checks levels against the ledger and in-transit transfers (logs). |

Add a job: append a `JobDefinition` to `src/registry.ts`. Handlers must be idempotent. Web code imports `@gk/jobs/registry` (no pg-boss in the bundle).
