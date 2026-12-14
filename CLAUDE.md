# CLAUDE.md — Gurukulam Store

Education e-commerce (books, stationery, uniforms, kits) for web + Android + iOS.
Requirements: `docs/SPEC.md`. Plan, schema, state machines: `docs/PLAN.md`. Assumptions: `docs/DECISIONS.md`.

## Current status
- Step 1 (plan) written; **awaiting approval**. No code yet.
- Build one phase at a time (SPEC §11). Each phase ends with typecheck + lint + tests, seed refresh, and a manual QA checklist.

## Stack
Turborepo + pnpm · Next.js 16 App Router (`output: 'standalone'`) · Expo SDK 58 + Expo Router + NativeWind · Tailwind 4 + shadcn/ui · PostgreSQL (Supabase) · Drizzle ORM + drizzle-kit (SQL migrations checked in) · Supabase Auth behind `packages/auth` · Zod · pg-boss · Razorpay · Shiprocket/Delhivery · MSG91 / Resend · Vitest + Playwright · Sentry + pino. Node 22, pnpm 10.

## Layout
`apps/web` (storefront, `/admin`, `/store`, `/agent`, REST `/api/v1/*`), `apps/mobile`, `apps/worker`.
`packages/`: config, db, core, pricing, validators, api-client, auth, storage, payments, shipping, notifications, geo, jobs, i18n, ui-tokens, ui, logger. See `docs/PLAN.md` §A.

## Commands (available after Phase 1)
- `pnpm i` · `pnpm dev` · `pnpm build`
- `pnpm typecheck` · `pnpm lint` · `pnpm test`
- `pnpm db:up` (local Postgres in Docker) · `pnpm db:generate` · `pnpm db:migrate` · `pnpm db:seed`

## Non-negotiable domain rules
1. **Server owns money, stock, discounts, status.** Clients send ids, quantities, and choices only. Never trust client prices, discounts, or availability.
2. All such changes run **inside a DB transaction**; stock uses conditional `UPDATE … WHERE on_hand - reserved >= qty` (or `FOR UPDATE`), rows locked in `(sku_id, location_id)` order.
3. Money is **integer paise**; GST rates in basis points; prices are GST-inclusive.
4. Timestamps stored UTC; business rules (offers, coupons, reports, pickup windows) evaluated in **Asia/Kolkata**. Pass `now` explicitly into pricing.
5. Every price calculation goes through `packages/pricing` (pure, no I/O). Order lines store a price snapshot.
6. Every availability check goes through `resolveAvailability(items, pincode)` in `packages/core`.
7. Every stock change writes an `inventory_movements` row (append-only ledger). Levels must be rebuildable from the ledger.
8. Every shipment status change goes through the state machine `transition()` and writes `shipment_events`. Order status is derived from shipments.
9. Webhooks (payment, shipping) verify signatures and are idempotent via `webhook_events (source, event_id)`.
10. Pickup codes / OTPs: HMAC-hashed with a pepper, last-2-digit hint only, rate-limited (5 tries → 15-min lock), every attempt logged.
11. RLS on every table **and** server-side role checks. Store-scoped users see only their store(s).
12. Audit log for every stock, price, and status change.
13. Portability: must run on Vercel + Supabase and on an Ubuntu VPS with only env changes. No Supabase-only features in business logic; no Redis dependency.
14. All user-facing strings in `packages/i18n` (English first).

## Conventions
- Strict TypeScript, no `any` without a comment. ESLint + Prettier. Conventional Commits.
- External services behind interfaces with real + `fake` adapters (fake used in dev/CI when keys are absent).
- Shared Zod schemas in `packages/validators`; REST handlers validate input with them; OpenAPI generated from them.
- Tests: pure logic → Vitest unit; DB logic → Vitest against real Postgres (Docker/CI service); flows → Playwright.
- Ambiguities → add an entry to `docs/DECISIONS.md` and continue; ask only when a wrong guess is expensive to undo.
- README per app and package.
