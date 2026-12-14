# @gk/jobs

Background jobs on pg-boss (Postgres-backed, no Redis). Job handlers are plain functions so they run both in the VPS worker (`apps/worker`) and from Vercel Cron routes (`/api/v1/cron/*`).
