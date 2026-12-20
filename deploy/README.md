# Deploying Gurukulam Store

The same code runs in two ways, chosen by environment variables only (rule 13, D-103):

|          | **Vercel + Supabase**                                        | **Ubuntu VPS** (`deploy/vps/`)                                       |
| -------- | ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Web      | Vercel (region `bom1`, Mumbai)                               | Docker: Next.js standalone behind Caddy (TLS)                        |
| Jobs     | Vercel Cron → `/api/v1/cron/<job>`                           | `worker` container (pg-boss)                                         |
| Database | Supabase (option A)                                          | Supabase (A), self-hosted Supabase (B) or Postgres 16 (C)            |
| Files    | Supabase Storage                                             | Supabase Storage, or the `storage` volume (`STORAGE_PROVIDER=local`) |
| Backups  | Supabase daily backups / PITR + `backup.sh` from any machine | `backup.sh` nightly to R2/S3                                         |
| Deploys  | Vercel Git integration                                       | GitHub Actions "Deploy (VPS)" → GHCR → SSH                           |

Every variable is described in `.env.example`; VPS-only ones are in `deploy/vps/env.example`. Run the go-live checklist in `docs/SECURITY.md` before the first production release.

## 1. Supabase (staging and production)

Create two projects in region `ap-south-1` (Mumbai): `gurukulam-staging` and `gurukulam-prod`. For each:

1. **Database URLs.**
   - `DATABASE_URL` is the transaction pooler (port 6543). On Vercel also set `DATABASE_POOL_MODE=session` and `DATABASE_POOL_MAX=2`: the app then uses the session pooler on the same host, because pipelined queries hang in transaction mode (D-106). The web app attaches its pool with `attachDatabasePool`, so suspended instances do not keep those connections (D-111).
   - `DATABASE_URL_DIRECT` is the session pooler or direct connection (port 5432). Migrations and the worker use it. The direct host is IPv6-only, so use the session pooler from IPv4-only machines such as GitHub runners and many VPSs.
2. **Migrations.** From a checkout, run `DATABASE_URL_DIRECT=… pnpm db:migrate`. On the VPS, `deploy.sh` runs them for you. Migration 0000 detects Supabase's roles and `auth` schema and leaves them alone.
3. **Storage.** Create a public bucket `catalog` and a private bucket `private`. Then set `STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `STORAGE_BUCKET=catalog` and `STORAGE_PRIVATE_BUCKET=private`.
4. **Auth.**
   - Set `AUTH_PROVIDER=supabase`.
   - Enable the Phone provider with the SMS gateway (MSG91 via Supabase's SMS hook, or Twilio), and Email for staff.
   - Turn off public email sign-ups: staff are invited.
   - Set `SUPABASE_ANON_KEY`.
5. **Seed only staging.** `pnpm db:seed` creates demo data and staff passwords: never run it against production. Create the first production admin from a checkout with the production `DATABASE_URL_DIRECT` and Supabase keys in the environment:

   ```bash
   STAFF_INITIAL_PASSWORD='<12+ characters>' pnpm --filter @gk/seed staff:grant owner@example.com super_admin --name "Owner"
   ```

   Use the same command for store staff (`store_manager GK-XXX`, `store_staff`, `delivery_agent` with a location code; a `+91…` phone gives an OTP-only account). Every grant is audited.

6. **Backups.** Production needs at least the Pro plan (daily backups). PITR is recommended. Also run `backup.sh` somewhere (a small VPS or a scheduled GitHub Action) for an off-platform copy.

## 2. Vercel

1. Import the repository and set **Root Directory** to `apps/web`. The framework is detected as Next.js. The build command is `cd ../.. && pnpm turbo run build --filter=@gk/web` and the install command is `pnpm install --frozen-lockfile`.
2. Environment variables:
   - **Production** uses the prod Supabase project. **Preview** uses staging.
   - Set `APP_URL` to each environment's own URL.
   - Set `CRON_SECRET`, a random string of 32+ characters. Vercel Cron then sends it as `Authorization: Bearer …` automatically.
   - Set `APP_VERSION` to `$VERCEL_GIT_COMMIT_SHA` (use the system variable), plus the Sentry, Razorpay, MSG91, Resend and courier keys.
3. **Cron** (D-105; both files are checked against the worker schedule by `packages/jobs/test/vercel-crons.test.ts`):
   - `apps/web/vercel.json` is the **Hobby** variant: every job once a day. Abandoned checkouts then hold stock, and order messages wait, for up to a day.
   - `apps/web/vercel.pro.json` is the full schedule (`reservation-expiry` and `notifications-send` every minute, others every 5–10 minutes). On **Pro**, copy it over `vercel.json`.
   - Or keep Hobby and call the endpoints from an external scheduler (for example cron-job.org every minute, with `Authorization: Bearer $CRON_SECRET`), or run the VPS worker.
4. **Images.** Optimised images count against Vercel's image transformation quota. If the plan's quota is too small, set `IMAGE_OPTIMIZATION=off` (D-100).
5. **Domain.** Add the domain in Vercel. The HSTS header is sent from the app.
6. **Webhooks.** Point them at the production URL:
   - Razorpay: `/api/v1/webhooks/razorpay`
   - Shiprocket: `/api/v1/webhooks/shipping/rocket`
   - Delhivery: `/api/v1/webhooks/shipping/delhivery`

## 2a. Login and provider keys

- Use `AUTH_PROVIDER=app` and `CUSTOMER_LOGIN=email` (or `both` once an SMS provider is set up). Login codes go out through the email (or SMS) settings below; nothing is configured in Supabase Auth (D-104).
- Sign in to `/admin` as a super admin, open **Integrations** and fill in **Email**: for Gmail, `smtp.gmail.com`, port `465`, the Gmail address and an app password (Google Account → Security → 2-Step Verification → App passwords). Press **Send a test email to me**.
- Add Razorpay, Shiprocket/Delhivery and MSG91 the same way when the accounts exist; each takes effect within a minute. Keys can also be set as env vars (VPS); a key saved in admin wins while it is on.
- Browser notifications (PWA, D-107): generate a VAPID pair once per environment (`npx web-push generate-vapid-keys`) and set `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY` (secret) and `WEB_PUSH_SUBJECT` (`mailto:` contact), as env vars or under **Integrations → Browser notifications**. Keep the same pair afterwards: a new pair makes every existing browser subscription stop working. Customers turn notifications on from `/account` or after placing an order. On iPhone they work only after **Add to Home Screen**.
- Until Razorpay is on, payments use the fake provider, which production refuses unless `FAKE_AUTH_ALLOW_IN_PRODUCTION=1`: set that **only on a test deployment**, never with real customers.

## 3. Ubuntu VPS

Sized for 8 GB RAM / 4 vCPU (Ubuntu 22.04 or 24.04). Memory limits are in `docker-compose.yml`.

### First time

1. Create the server with your SSH key. Then, as root, run `bash setup.sh deploy`. It:
   - sets up the firewall (22/80/443) and fail2ban, with SSH by key only and no root login;
   - creates the `deploy` user and installs Docker, 4 GB swap, unattended upgrades and Docker log rotation (10 MB × 5 per container);
   - creates `/srv/gurukulam` and installs the backup timer.
2. As `deploy`: `cp env.example /srv/gurukulam/.env`, then fill in every value (app variables from `.env.example`) and `chmod 600 .env`.
3. Point DNS (A/AAAA) for `DOMAIN` and `www.DOMAIN` at the server. Caddy gets certificates on first start.
4. In GitHub → Settings → Environments, create `staging` and `production` (add required reviewers for production):
   - **Secrets:** `VPS_HOST`, `VPS_USER=deploy`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS` (`ssh-keyscan -t ed25519 <host>`), and optionally `SENTRY_AUTH_TOKEN`.
   - **Variables:** `APP_DOMAIN`, plus optional `NEXT_PUBLIC_SENTRY_DSN`, `SUPABASE_URL`, `IMAGE_OPTIMIZATION`, `SENTRY_ORG` and `SENTRY_PROJECT`.
5. Run **Actions → Deploy (VPS)** for the environment. Then `sudo systemctl start gurukulam-backup.timer`.

### Every release

**Deploy (VPS)** builds `ghcr.io/<repo>-web` and `-worker`, tagged with the commit, copies the compose files and runs `deploy.sh <tag>` over SSH:

1. Pull the images.
2. Run migrations (from the worker image).
3. Start a second web container on the new image and wait for its `/api/health` check.
4. Stop the old container. Caddy re-resolves its upstreams every 2 s, so no requests are dropped.
5. Restart the worker and make sure Caddy is running.
6. Record the release in `.deploy-state`.

The workflow then checks that `https://APP_DOMAIN/api/health` reports the new version and creates a Sentry release.

- **Rollback:** `./deploy.sh rollback` on the server goes back to the previous tag. Migrations are forward-only and additive, so older code keeps working against a newer schema. Never edit an applied migration.
- **Logs:** `docker compose logs -f web worker` (JSON lines from pino). Rotation keeps about 50 MB per container.

### Backups and the restore drill

- `backup.sh` runs nightly at 02:00 IST through the systemd timer. It:
  - takes `pg_dump` of the `public`, `app` and `drizzle` schemas (custom format), encrypted when `BACKUP_PASSPHRASE` is set;
  - uploads it to `BACKUP_S3_BUCKET` (R2: set `BACKUP_S3_ENDPOINT`), keeping **14 daily and 8 weekly** copies;
  - pings `BACKUP_PING_URL` when it succeeds.
- Store `BACKUP_PASSPHRASE` in a password manager as well. Without it the dumps cannot be read.
- **Restore drill, monthly:** `./restore.sh drill`. It downloads the newest dump into a throwaway Postgres 16 container, applies migration 0000 (extensions, roles, auth shim) and restores. It then checks the order, product and migration counts and the RLS policies, and runs `app.rebuild_inventory_levels(false)`, which must return 0. Write the result in the ops log.
- **Real restore:** `./restore.sh into <empty-db-url> [daily/…dump]`, then point `DATABASE_URL*` at it and deploy. Re-apply any account erasures made after the backup date (`docs/DATA-RETENTION.md`).

### Monitoring

- **Uptime:** an external monitor (UptimeRobot, Better Stack, …) on `https://DOMAIN/api/health` every minute. It returns 503 when the database is unreachable.
- **Worker alive:** set `HEARTBEAT_URL` to a healthchecks.io-style check with a 5-minute period. The `system-heartbeat` job pings it, so a stopped worker raises an alert.
- **Backups:** `BACKUP_PING_URL` as a daily check.
- **Errors:** Sentry (D-101), with releases created by the deploy workflow.
- **Host:** `docker stats`, plus the provider's CPU, disk and memory alerts. Alert when the disk passes 80%.

## 4. Database options (VPS)

| Option | What                                                                                          | When                                                                                    | Changes                                                                                                                                                                                                                        |
| ------ | --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **A**  | Keep Supabase Cloud (database, auth, storage)                                                 | **Recommended first.** Managed backups, PITR and auth; the VPS only runs web and worker | None: same env as Vercel                                                                                                                                                                                                       |
| **B**  | Self-hosted Supabase (its docker-compose) on a second VPS                                     | You need to leave Supabase Cloud but keep Supabase Auth and Storage                     | `SUPABASE_URL` and keys point at the self-hosted instance; `DATABASE_URL*` at its Postgres                                                                                                                                     |
| **C**  | Plain Postgres 16 on this VPS (`--profile db`), files in the `storage` volume or any S3 store | Lowest cost and full control; you run backups (`backup.sh`) and upgrades yourself       | `DATABASE_URL*=postgres://…@postgres:5432/…`, `STORAGE_PROVIDER=local`. Auth needs a provider behind `packages/auth` other than Supabase (phone OTP through MSG91 directly); this is a follow-up, so plan it before choosing C |

Business logic never depends on Supabase features: RLS uses portable roles and `auth.uid()` from migration 0000, and auth and storage sit behind interfaces. Moving between A, B and C is a data migration (`backup.sh` / `restore.sh into …`) plus env changes.

## 5. Moving hosts (Vercel ↔ VPS)

1. Bring the new host up against the same database (option A), with the same secrets: `SESSION_SECRET` and `CODE_PEPPER` must stay the same, or sessions and pickup codes stop working.
2. Switch DNS. Keep the old host running until the TTL has passed.
3. Update the webhook URLs only if the domain changed.
4. **Mobile apps** read `EXPO_PUBLIC_API_BASE_URL` at build time (`apps/mobile/eas.json`). If the API domain stays the same, nothing changes. If it moves, update the value per profile and publish an EAS Update to each channel (`eas update --channel production`): JS-only, so no store release is needed (D-090).
5. Jobs: when the VPS worker takes over from Vercel Cron, remove the `crons` from `vercel.json` (or the Vercel project), so jobs do not run twice. They are idempotent, but there is no need to double the load.
