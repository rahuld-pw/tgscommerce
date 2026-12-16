# Phase 10 — manual QA checklist (Hardening and deployment)

Local setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm build && pnpm --filter @gk/web start`. Staging items need a deployed staging environment (`deploy/README.md`).

## Security

- [ ] Response headers on `/`, `/admin` and `/api/v1/catalog/categories`: `Content-Security-Policy`, `Strict-Transport-Security` (not in dev), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`. Browser console shows no CSP violations on home, listing, product, cart, checkout (Razorpay test mode on staging), admin and store pages.
- [ ] Wrong OTP 10 times for one phone → "Too many attempts"; from one IP across many phones the limit trips at 50 failures/hour.
- [ ] Customer A cannot open customer B's order (`/orders/<B's order>` → not found; `GET /api/v1/orders/<B>` → 404).
- [ ] Store staff at GK-BLR-N cannot open another store's panel (`/store/<other>/stock` → no access) or its shipments via REST.
- [ ] `pnpm --filter @gk/core test rls-matrix` passes (every role × table).
- [ ] `/api/v1/cron/<job>` without the Bearer secret → 401.
- [ ] Walk the go-live checklist in `docs/SECURITY.md`.

## Performance

- [ ] `pnpm --filter @gk/web lighthouse http://localhost:3000 / /c/books` passes the budget (4G throttling).
- [ ] Product images are served as AVIF/WebP at the card size (DevTools → Network); with `IMAGE_OPTIMIZATION=off` they come straight from `/api/v1/media/…`.
- [ ] Listing pages with a pincode chosen stay under ~300 ms server time after the first request.

## Errors, retention, legal

- [ ] With `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` set on staging: throw a test error (an admin action against a broken record, or a bad cron run) → the event appears in Sentry without cookies, auth headers, bodies or `?code=` values, tagged with the release.
- [ ] Without the DSNs, no Sentry script loads in the browser.
- [ ] `/privacy` and `/terms` render from the footer, show the draft notice and the `LEGAL_*` / `SUPPORT_*` details (or "to be added" when unset); terms show the pickup and return windows from settings.
- [ ] Run `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/v1/cron/data-retention`: the response lists deleted counts; orders, invoices and the ledger are untouched.

## Vercel (staging)

- [ ] Project root `apps/web`, region `bom1`; Preview uses the staging Supabase project.
- [ ] Vercel → Cron Jobs lists every job from `vercel.json`; each run shows 200 in the logs (Pro plan, or external scheduler on Hobby).
- [ ] `/api/health` returns `ok` with the commit as the version.
- [ ] Razorpay and courier webhooks reach staging (dashboard test events).

## VPS (staging)

- [ ] `setup.sh deploy` on a fresh Ubuntu server: `ufw status` shows 22/80/443 only; root SSH and password login refused; `fail2ban-client status sshd` running; `swapon` shows the swap file.
- [ ] Run **Deploy (VPS)** for staging: the job passes, including the health check against the domain; Caddy serves a valid certificate.
- [ ] Zero downtime: during a second deploy, run `while true; do curl -s -o /dev/null -w '%{http_code}\n' https://DOMAIN/api/health; sleep 0.2; done` — only 200s.
- [ ] `./deploy.sh rollback` goes back to the previous tag (`/api/health` version changes), then deploy the latest again.
- [ ] `docker stats`: web, worker and caddy stay within their limits under normal browsing.
- [ ] Stop the worker (`docker compose stop worker`): the heartbeat monitor alerts within ~10 minutes. Start it again.
- [ ] `sudo systemctl start gurukulam-backup.service`: a dump appears under `daily/` in the bucket and the backup ping arrives. On a Sunday (IST), also under `weekly/`.
- [ ] `./restore.sh drill` completes: counts printed, ledger mismatches 0. Note the date in the ops log.

## Staff accounts

- [ ] `STAFF_INITIAL_PASSWORD=… pnpm --filter @gk/seed staff:grant new.manager@example.com store_manager GK-BLR-N --name "New Manager"`: the account can sign in on the Staff tab and sees only that store. Running it again says "already has". `/admin/audit` shows `staff.role_granted`.

## Mobile host move

- [ ] Change `EXPO_PUBLIC_API_BASE_URL` for the preview profile to the staging VPS domain and publish an EAS Update to `preview`: an installed preview build picks it up after a restart and still signs in, browses and checks out.
