# @gk/worker

Background worker for the VPS deployment. Starts pg-boss, schedules every job in `@gk/jobs` (cron in Asia/Kolkata) and processes them. On Vercel, Vercel Cron triggers the same handlers through `/api/v1/cron/*` instead.

```bash
pnpm --filter @gk/worker dev     # watch mode
pnpm --filter @gk/worker start
```

Stops gracefully on SIGTERM (finishes running jobs, up to 20 s).
