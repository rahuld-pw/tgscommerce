# @gk/worker

Background worker for the VPS deployment. Starts pg-boss, schedules every job in `@gk/jobs` (cron in Asia/Kolkata) and processes them. On Vercel, Vercel Cron triggers the same handlers through `/api/v1/cron/*` instead.

```bash
pnpm --filter @gk/worker dev     # watch mode
pnpm --filter @gk/worker start
pnpm --filter @gk/worker migrate  # apply SQL migrations (DATABASE_URL_DIRECT), used by deploy/vps/deploy.sh
```

Reads the root `.env`: `DATABASE_URL`, `CODE_PEPPER`, `SESSION_SECRET`, the payments keys (`PAYMENTS_PROVIDER`, `RAZORPAY_*`) and the courier keys (`SHIPPING_PROVIDERS`, `SHIPROCKET_*`, `DELHIVERY_*`) for refund and tracking jobs.

Stops gracefully on SIGTERM (finishes running jobs, up to 20 s).

With `SENTRY_DSN` set, job failures are reported to Sentry (scrubbed). The `system-heartbeat` job pings `HEARTBEAT_URL` every 5 minutes so a stopped worker raises an alert. Docker image: `deploy/vps/Dockerfile` (target `worker`).
