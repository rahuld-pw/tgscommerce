# Security review — Gurukulam Store

Reviewed in Phase 10 (2026-12) against OWASP ASVS 4.0.3, level 2 for the parts that apply to this app.
Re-run this review before each major release and after any new table, role or public endpoint.

## Summary of Phase 10 fixes

| Finding                                                                                                                                 | Fix                                                                                      | Ref   |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----- |
| Client IP was taken from the first `X-Forwarded-For` entry (client-controlled): limits by IP could be bypassed                          | `clientIpFromHeaders()`: `X-Real-IP` (set by Vercel / Caddy), else the last XFF hop      | D-097 |
| No limit on failed logins per IP (only per phone / email)                                                                               | `auth-fail:ip:<ip>` 50 failures/hour across OTP and password logins                      | D-097 |
| No Content-Security-Policy or HSTS                                                                                                      | CSP (self + Razorpay), HSTS 2 years in production, COOP                                  | D-098 |
| Customers could `UPDATE` any column of their own profile (`is_blocked`, consents, phone) through RLS                                    | Column-level grants: only `full_name, locale, default_address_id, updated_at`; no INSERT | D-099 |
| `authenticated` could update/delete `audit_logs` (RLS stopped it, grants did not) and write `webhook_events`, `rate_limits`, dev tables | Grants revoked (migration 0015); `audit_logs` stays INSERT-only for `authenticated`      | D-099 |

## RLS matrix

`packages/core/test/rls-matrix.int.test.ts` checks, against a real order, for every public table:

- Each table is listed in a class (public, own, ownRead, order, store, admin, internal). The test fails when a new table is not classified.
- RLS is enabled on every table. Only the internal tables (`rate_limits`, `dev_otps`, `dev_credentials`) have no policies: they are reached only through the owner connection.
- No role has TRUNCATE. `anon` has SELECT only.
- **Reads:** anonymous visitors see only catalogue tables. A stranger customer sees only their own rows. The order's customer sees their order, items, shipment and payment. Staff of the shipping location see the shipment; staff and agents of another store do not. Store tables are visible only for the staff member's own locations, and admin/internal tables show 0 rows.
- **Writes:** a no-op UPDATE and a DELETE of every table touch no row for anon, a stranger, or staff of another store.
- Profile column limits as above. Even an admin cannot delete `audit_logs` or change `inventory_movements` (append-only trigger).

Admins see and change everything through `admin_all` by design; their actions are audited.

Defence in depth: RLS is the second line. Every server action and REST route also checks the role first (`assertCan`, `assertAtLocation`, `requirePanel`, `requireApiUser`). The owner connection (`withServiceTx`, report queries, the outbox) is used only after such a check.

## Rate limits (DB-backed, `packages/db/src/rate-limit.ts`)

All use a fixed window in Postgres (no Redis, rule 13).

| What                                    | Key                               | Limit                                             |
| --------------------------------------- | --------------------------------- | ------------------------------------------------- |
| OTP send, per phone                     | `otp:phone:<phone>`               | 5 / 15 min                                        |
| OTP send, per IP                        | `otp:ip:<ip>`                     | 20 / hour                                         |
| OTP verify failures, per phone          | `otp-verify:<phone>`              | 10 / 15 min                                       |
| Password failures, per email            | `pw:<email>`                      | 10 / 15 min                                       |
| Login failures, per IP (OTP + password) | `auth-fail:ip:<ip>`               | 50 / hour                                         |
| Coupon checks (cart and quote API)      | `coupon:<user or cart or ip>`     | 20 / 10 min                                       |
| Geocoding (current location)            | `geo:ip:<ip>`                     | 30 / hour                                         |
| Pickup code lookup at a store           | `pickup-lookup:<location>:<user>` | 10 / 15 min                                       |
| Pickup code / delivery OTP checks       | per code (`verification_codes`)   | 5 wrong tries → 15 min lock; every attempt logged |
| Delivery OTP resend                     | per code                          | 60 s apart, 5 sends max                           |
| App → web handoff                       | one-time code                     | 2 min, single use, path allowlist                 |

The exact key spelling lives in the code; this table describes what each limit covers.

**Client IP (D-097).** Only the edge sets `X-Real-IP`: Vercel does it, and the VPS Caddyfile sets `header_up X-Real-IP {remote_host}`. If the app is ever put behind another proxy, that proxy must set or overwrite `X-Real-IP`. Otherwise the IP falls back to the last `X-Forwarded-For` hop, which the nearest proxy appends.

## ASVS checklist (level 2, relevant chapters)

| Area                       | Status | Notes                                                                                                                                                                            |
| -------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1 Architecture            | ✅     | Server owns money, stock and status. Clients send ids and quantities only (rules 1–8). Threat areas: payment callbacks, codes, RLS.                                              |
| V2 Authentication          | ✅     | Phone OTP via the provider. Staff passwords via Supabase Auth. Rate limits above. Fake provider refused in production unless `FAKE_AUTH_ALLOW_IN_PRODUCTION` is set (E2E only).  |
| V3 Session management      | ✅     | httpOnly, Secure (prod), SameSite=Lax cookies. Bearer tokens in the app's secure store. Logout revokes the session. Handoff codes are one-time.                                  |
| V4 Access control          | ✅     | `authz.ts` permissions + `assertAtLocation`, and RLS underneath. Matrix test above.                                                                                              |
| V5 Validation and encoding | ✅     | Zod on every REST body and form. React escapes output. Raw SQL only through Drizzle `sql` parameters (`uuidArray` for lists). CSV export guards formula injection (`reportCsv`). |
| V6 Cryptography            | ✅     | Codes are HMAC-SHA256 with a pepper, plus an AES-GCM copy for resend (D-058). Webhook HMACs are compared in constant time.                                                       |
| V7 Errors and logging      | ✅     | `handleApiError` hides internals. pino redacts auth headers, cookies and codes. Plain codes never logged or queued. Audit log for stock, price and status changes.               |
| V8 Data protection         | ⚠️     | Retention job and privacy policy added in Phase 10 (see `docs/DATA-RETENTION.md`). Backups encrypted at rest by the bucket.                                                      |
| V9 Communications          | ✅     | HTTPS only (Vercel / Caddy). HSTS in production.                                                                                                                                 |
| V10 Malicious code         | ✅     | Lockfile pinned. `pnpm audit --prod`: 2 moderate (see below).                                                                                                                    |
| V11 Business logic         | ✅     | Stock uses conditional updates in a transaction. Exactly-once order creation. Idempotent webhooks (`webhook_events`).                                                            |
| V12 Files                  | ✅     | Proof photos go to a private bucket (size and type checked) and are served only by `/api/v1/proofs/*` after a role check (D-076).                                                |
| V13 API                    | ✅     | CSRF: server actions check Origin (Next.js) and cookies are SameSite=Lax. The REST API takes JSON or bearer tokens. CORS is not enabled.                                         |
| V14 Configuration          | ✅     | Security headers in `next.config.ts`. Secrets only in env. `.env` is git-ignored. Cron and webhook routes need a secret or signature.                                            |

### Content-Security-Policy (D-098)

`default-src 'self'`. Scripts come from self plus `checkout.razorpay.com`; frames from the Razorpay checkout hosts. Images may come from any https host (product images on the CDN). `frame-ancestors 'none'`, `object-src 'none'`, `form-action 'self'`.
`'unsafe-inline'` stays for scripts and styles because Next.js inlines its bootstrap scripts. Moving to nonces would make every page dynamic, which costs more than it gains here. Revisit if third-party scripts are ever added.

### Dependency audit

`pnpm audit --prod` (2026-12-16): 2 moderate advisories in `minimatch` via `expo > @expo/fingerprint`. This is build-time tooling for the mobile app, and its input is not user-controlled, so it is accepted until Expo updates it.
`.github/workflows/audit.yml` runs `pnpm audit --prod --audit-level high` every Monday. Dependabot (`.github/dependabot.yml`) opens weekly update PRs once it is enabled for the repository.

## Before go-live (manual)

- [ ] Rotate every secret from `.env.example` defaults: `CODE_PEPPER`, `CRON_SECRET`, webhook secrets, `SEED_STAFF_PASSWORD`. Never run `pnpm db:seed` against production.
- [ ] `AUTH_PROVIDER=supabase` and `FAKE_AUTH_ALLOW_IN_PRODUCTION` unset. `PAYMENTS_PROVIDER=razorpay`.
- [ ] Supabase: disable public sign-ups for email/password (staff are invited). Keep the service-role key server-only.
- [ ] Check the response headers on the production domain (securityheaders.com) and the Razorpay checkout under the CSP.
- [ ] Turn on GitHub secret scanning and branch protection for `main`.
