# CLAUDE.md — Gurukulam Store

Education e-commerce (books, stationery, uniforms, kits) for web + Android + iOS.
Requirements: `docs/SPEC.md`. Plan, schema, state machines: `docs/PLAN.md`. Assumptions: `docs/DECISIONS.md`.

## Current status

- Plan approved 2026-12-14. **Phases 1 (Foundation), 2 (Catalog and locations), 3 (Inventory), 4 (Pricing), 5 (Cart and checkout), 6 (Fulfilment, own stores), 7 (Couriers), 8 (Mobile app), 9 (Notifications and reports) and 10 (Hardening and deployment) done.** All planned phases are built, plus growth features (booklists, slots, loyalty, partners, SEO); next is the go-live checklist (`docs/SECURITY.md`, `docs/qa/phase-10.md`). QA checklists: `docs/qa/`.
- Build one phase at a time (SPEC §11). Each phase ends with typecheck + lint + tests, seed refresh, and a manual QA checklist.
- Open items: real launch cities (seed uses placeholders, DECISIONS D-012); Shiprocket/Delhivery adapters not yet run against a sandbox (D-078); app store/EAS project setup, real API hosts in `eas.json` and on-device QA (`docs/qa/phase-8.md`) still to do (D-090); MSG91/Resend not run against live accounts and DLT template ids are placeholders (D-091); legal pages are drafts that need a lawyer's review and real business details (D-102); no real staging/production deploy has been run yet, and the VPS images were checked without a Docker daemon (D-103).

## Stack

Turborepo + pnpm · Next.js 16 App Router (`output: 'standalone'`) · Expo SDK 58 + Expo Router + NativeWind · Tailwind 4 + shadcn/ui · PostgreSQL (Supabase) · Drizzle ORM + drizzle-kit (SQL migrations checked in) · Supabase Auth behind `packages/auth` · Zod · pg-boss · Razorpay · Shiprocket/Delhivery · MSG91 / Resend · Vitest + Playwright · Sentry + pino. Node 22, pnpm 10.

## Layout

`apps/web` (storefront, `/admin`, `/store`, `/agent`, REST `/api/v1/*`), `apps/mobile`, `apps/worker`.
`packages/`: config, db, core, pricing, validators, api-client, auth, storage, payments, shipping, notifications, geo, jobs, i18n, ui-tokens, ui, logger. See `docs/PLAN.md` §A.

## Commands

- `pnpm i` · `pnpm dev` · `pnpm build` · `pnpm format`
- `pnpm typecheck` · `pnpm lint` · `pnpm test` (integration tests need Postgres; see `TEST_DATABASE_URL`)
- `pnpm db:up` (local Postgres in Docker) · `pnpm db:generate` (after schema edits) · `pnpm db:migrate` · `pnpm db:seed` · `pnpm db:reset` (local only)
- `pnpm --filter @gk/web e2e` (Playwright; builds must exist: `pnpm --filter @gk/web build`)
- `pnpm --filter @gk/worker dev` (pg-boss scheduler) · `pnpm --filter @gk/mobile dev` (Expo)
- Set `TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1` in sandboxes without outbound access.

## How things are wired (Phase 1)

- One `.env` at the repo root (see `.env.example`); Next.js, scripts and the worker all load it; real env vars win.
- Schema: `packages/db/src/schema/*` → `pnpm db:generate` → SQL in `packages/db/migrations`. Hand-written SQL (extensions, auth shim, RLS, triggers) lives in custom migrations (`drizzle-kit generate --custom`). Never edit an applied migration; add a new one.
- Every new table needs RLS enabled + policies in a migration, and a row in `docs/PLAN.md` §C.
- DB access: `withUserContext(db, {userId}, fn)` for user actions (RLS applies), `withAnonContext` for public reads, `withServiceTx` only after an explicit server-side permission check + `writeAudit`.
- Auth: `apps/web/server/auth.ts` → `currentUser()`, `requireUser()`, `requirePanel()`; API routes use `requireApiUser()` and `handleApiError()`. `proxy.ts` only checks a cookie exists for `/admin`, `/store`, `/agent`.
- Seed data: `packages/seed` (deterministic ids via `sid()`, idempotent). Staff password: `SEED_STAFF_PASSWORD`; demo customer `+919900000001`, OTP = `FAKE_OTP_CODE`.
- Jobs: add a `JobDefinition` to `packages/jobs/src/registry.ts` (cron in IST, handler idempotent).
- Next.js 16: middleware is `proxy.ts`; route types via `next typegen`; read `node_modules/next/dist/docs` before using unfamiliar APIs.

## How things are wired (Phase 2)

- Admin writes: `adminTx(ctx, permission, (tx, audit) => …)` in `packages/core/src/admin/tx.ts` (assertCan → RLS-scoped tx → `mapDbError`; call `audit()` for every change). Web server actions wrap it with `runAdmin()` (`apps/web/server/admin-action.ts`), which returns form state and revalidates. Permissions live in `packages/core/src/authz.ts`.
- Passing a list of ids into raw `sql`: use `uuidArray(ids)` from `@gk/core` (Drizzle expands JS arrays to `($1,$2)`).
- Storefront location: `currentLocation()` in `apps/web/server/location.ts` (cookie `gk_loc` → default address → none). Location-dependent API responses are CDN-cacheable only when the pincode is in the URL (DECISIONS D-030).
- REST: response schemas in `packages/validators/src/api.ts` (with `.meta({ id })`) → `/api/v1/openapi.json`. After changing them run `pnpm --filter @gk/api-client generate` (CI fails if stale). `apps/web/server/api-contract.ts` asserts core types match.
- CSV import/export: `packages/core/src/admin/csv.ts` (rupees + GST %, all-or-nothing, D-032). Pincode dataset: `pnpm --filter @gk/core pincodes:import <csv> [--dry-run]`.
- Env added: `GEO_PROVIDER` (none|nominatim|google), `NOMINATIM_URL`, `GOOGLE_MAPS_API_KEY`, `STORAGE_PROVIDER` (local|supabase), `STORAGE_LOCAL_DIR`, `STORAGE_BUCKET`.
- E2E helpers in `apps/web/e2e/helpers.ts` (`staffLogin`, `choosePincode`).

## How things are wired (Phase 3)

- Stock changes: only via `applyMoves` / `inventoryTx` in `packages/core/src/inventory/ledger.ts` (ordered locks, conditional update, ledger row, cache invalidation after commit). Never `UPDATE inventory_levels` elsewhere; test helpers too must write ledger rows (`setStock` does).
- Store-scoped checks: `assertAtLocation(actor, locationId, 'staff' | 'manager' | 'admin')` before the first write; role matrix in DECISIONS D-037. Inventory reads run under `withUserContext` (RLS).
- Checkout (Phase 4) reserves inside its own transaction: `expandKitLines` → `reserveStock` → after commit `stockChanged(skuIds)`; `releaseReservations` on failure. Expiry job `reservation-expiry`.
- Jobs run in the worker (pg-boss) or via `/api/v1/cron/<job>` with `Authorization: Bearer $CRON_SECRET`. Web imports `@gk/jobs/registry` only.
- UI: store panel `/store/[loc]/…` (stock, SKU, receive, transfers, counts, kits, movements, reorder); admin `/admin/inventory`, `/admin/transfers`. Forms use `runStore()` (store panel) or `runAdmin()`; shared actions in `apps/web/app/actions/inventory.ts`.
- `pnpm db:reset` then `select app.rebuild_inventory_levels(false)` should return 0; the admin "Check ledger" button runs the same check.

## How things are wired (Phase 4)

- Engine: `quote()` in `packages/pricing` (pure; pass `now`). Order: price → offers per line → coupon (best of both if not stackable) → shipping per shipment → GST per line; order-level amounts apportioned by largest remainder (DECISIONS D-045 to D-052).
- Server: `quoteCart(db, {lines, couponCode, userId, shipments, checkoutSessionId, now})` in `@gk/core` loads everything from the DB (owner connection: coupons/settings aren't shopper-readable). Checkout (Phase 5) must call it inside its transaction and snapshot the result on order lines; then reserve stock and a `coupon_redemptions` row (`reserved` → `confirmed`/`released`).
- Shelf prices: `offerPrices()`; `ProductCard`, `SkuView` and `KitQuote` carry `offer` (`OfferBadge`). UI: `<Price offer=…>` shows the label and a countdown in the last 3 days.
- Pricing config is cached 30 s in-process; call `pricingChanged()` after any direct pricing write (admin services already do; catalogue writes drop SKU pricing via `invalidateCatalogMeta`).
- Admin: `/admin/offers` (tier builder + calendar), `/admin/coupons`, `/admin/shipping-fees`; actions in `apps/web/app/admin/pricing-actions.ts`. Scope textarea format: `all`, `category: <slug>`, `product: <slug>`, `sku: <code>`, `kit: <code>`, `school: <slug>`, `grade: <n>`.
- REST: `POST /api/v1/pricing/quote` (coupon checks rate-limited); public shape in `apps/web/server/pricing-view.ts`; coupon messages from `t.pricing.couponErrors`.
- E2E must not depend on the real calendar: seed offers run Dec 2026 – Mar 2027, so tests create their own campaigns or use categories without seeded offers (accessories, uniforms).

## How things are wired (Phase 5)

- Cart: `@gk/core` cart services take a `CartOwner` (`{userId}` or `{guestToken}`) and filter by it explicitly (owner connection, D-053). Web: `cartOwner({create})` in `apps/web/server/cart.ts` (cookie `gk_cart`, apps send `X-Cart-Token`; responses return `cartToken`); login calls `mergeCartAfterLogin`. `viewCart()` re-checks every line (availability, price change, allocation, quote) and is what pages and `/api/v1/cart` render.
- Allocation: pure `allocate()` in `packages/core/src/checkout/allocate.ts`; `planCart()` feeds it from `resolveAvailability` (D-054).
- Checkout: `startCheckout` → `completePayment` (callback via `verifyCheckoutCallback`, or `handlePaymentWebhook`) → `placeOrder(tx, session, …)` in `packages/core/src/checkout/`. Order creation is exactly-once on the locked session row; late/mismatched payments re-reserve or refund (D-055 to D-057). Pass `CheckoutDeps` from `checkoutDeps()` (`apps/web/server/cart.ts`).
- Payments: `packages/payments` (`PaymentProvider`; Razorpay + fake with the same HMAC scheme). Env `PAYMENTS_PROVIDER` (fake|razorpay), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Webhook: `POST /api/v1/webhooks/razorpay`. The fake pay buttons exist only when the provider is fake.
- Documents: `packages/documents` (pdf-lib) renders invoices and packing slips from `invoiceDocument()` / `packingSlipDocument()` snapshots on demand (D-061). Numbers: `nextOrderNo`, `nextInvoiceNo` (D-059).
- Pickup codes: `issuePickupCode` (hash + AES copy, D-058); never log or queue the plain code.
- Settings read through `readSetting(db, key, fallback, validator)` (`packages/core/src/settings.ts`): `cod_enabled`, `cod_max_order_paise`, `pickup_expiry_days`, `consolidation_transfer_days`, `reservation_ttl_minutes`.
- Pages: `/cart`, `/checkout`, `/checkout/pay/[sessionId]`, `/orders/[orderNo]`, `/account/orders`; actions in `apps/web/app/actions/cart.ts`. E2E: `e2e/checkout.spec.ts`, `customerLogin`/`freshPhone` helpers; `e2e/global-setup.ts` clears loopback per-IP rate-limit counters.

## How things are wired (Phase 6)

- State machine: `packages/core/src/fulfilment/machine.ts` (`TRANSITIONS` per mode with who may take each edge, `commitsStock`, `deriveOrderStatus`). All moves go through `transition(fx, lockShipment(fx, id), {to, …})` inside `fulfilmentTx(deps, actor, fx => …)` (`context.ts`): it applies stock effects, writes `shipment_events` + audit, queues notices and re-derives the order status. After commit `fulfilmentTx` drops stock caches and sends collected refunds to the provider.
- Deps: `FulfilmentDeps {db, payments, pepper}`; web builds them with `fulfilmentDeps()` and the actor with `fulfilmentActor(user)` (`apps/web/server/fulfilment.ts`). Form actions use `runFx(panels, fn)`; all actions live in `apps/web/app/actions/fulfilment.ts`.
- Holds: `shipment_items.held_qty` / `source_location_id` (D-067). Consolidation receipt → `consolidationArrived()` (called from `receiveTransfer`).
- Codes: `checkCode` returns a miss instead of throwing so the attempt row commits; callers then `assertVerified(r, 'OTP' | 'pickup code')`. Never log or queue plain codes.
- Refunds: `createRefund` inside the tx, provider call after commit (`processRefund`, key `rf-<id>`); job `refund-retry`. Returns: `requestReturn` → `decideReturn` → `markReturnPickedUp` → `receiveReturn`. Cancellations: `cancelOrder` / `cancelShipment`; job `pickup-expiry`.
- Jobs get `fulfilment: () => FulfilmentDeps` in their context (worker builds payments from env; cron route uses the web services).
- Storage: `putPrivate` / `readPrivate` for proof photos (`saveProofPhotos`), served only by `/api/v1/proofs/*` (D-076). Env `STORAGE_PRIVATE_BUCKET`.
- UI: store `/store/[loc]/orders` (queue + `[shipmentId]`), `/store/[loc]/pickup` (verify → hand over), `/store/[loc]/returns`; agent `/agent` + `/agent/[shipmentId]`; admin `/admin/orders`, `/admin/returns`, `/admin/refunds`; customer order page has OTP, timeline, cancel, return form, refunds. REST: `POST /api/v1/orders/{orderNo}/cancel`, `POST /api/v1/orders/{orderNo}/returns`.
- E2E: `e2e/fulfilment.spec.ts`; global setup tops up SHIRT-22 at GK-BLR-N and clears pickup-lookup limits so reruns work.

## How things are wired (Phase 7)

- `packages/shipping`: `ShippingProvider` (serviceability, rates, create, label, pickup, track, cancel, NDR action, `verifyWebhook`/`parseWebhook`) with Shiprocket, Delhivery, manual and fake adapters; status maps in `status-maps.ts`. `createShipping(env)` → `Shipping {list, get, default}`; web `shipping()` in `server/services.ts`; `FulfilmentDeps.shipping`.
- Core (`packages/core/src/fulfilment/courier.ts`): `courierOptions`, `bookCourier` (claim → provider call outside the tx → save AWB + `awb_assigned`, D-079), `retryCourierPickup`, `courierLabel`, `markHandedToCourier` (stock committed), `applyTracking` (dedupe + forward-only `courierPath`, D-080), `handleShippingWebhook`, `pollCourierTracking` (job `courier-tracking`), `decideNdr`, `setCourierStatus`. `cancelShipment` cancels a booking at the provider first. `rto_delivered` restocks in `transition()` and records an `rto` return (D-081).
- Env: `SHIPPING_PROVIDERS` (fake|shiprocket|delhivery, comma list, first = default), `SHIPROCKET_EMAIL/PASSWORD/WEBHOOK_TOKEN/BASE_URL`, `DELHIVERY_API_TOKEN/WEBHOOK_TOKEN/BASE_URL`.
- Web: webhook `POST /api/v1/webhooks/shipping/[provider]` (`rocket` = Shiprocket, D-083); label `GET /api/v1/shipments/[id]/label`; `CourierCard` in the shipment panel (`courierPanelData()`); admin `/admin/couriers` (NDR/RTO queue); customer order page "Courier tracking". Dev "Simulate courier scan" (admin, fake provider) plays scans through the real webhook path.
- Seed: warehouse staff `staff.cwh-blr@…`, `manager.cwh-blr@…` (D-084). E2E: `e2e/courier.spec.ts` (Mumbai pincode 400001).

## How things are wired (Phase 8)

- App: `apps/mobile` (Expo Router file routes in `app/`: `(shop)` tabs, `store/[loc]` tabs, `agent`, `shipment/[id]`, `count/[countId]`, `orders/[orderNo]` …). It only uses REST via `@gk/api-client`; never compute prices or availability in the app. Pure helpers in `lib/logic.ts` (modes, QR parse, deep-link allowlist) have Vitest tests.
- Auth: bearer token in `expo-secure-store` (`lib/store.ts`); cart token in `X-Cart-Token`. Modes from roles (`availableModes`). Web handoff for payment/order pages: `POST /api/v1/auth/handoff` → `/auth/handoff?code=` (one-time, 2 min, `auth_handoffs`, same session; D-085). Web order page shows "Back to the app" when cookie `gk_app=1`.
- Staff/agent REST: `/api/v1/staff/locations[/{id}/shipments|stock|pickup/verify|counts]`, `/staff/counts/{id}[/lines|/submit]`, `/agent/drops`, `/shipments/{id}` (+ `actions`, `handover`, multipart `open-box`/`deliver`/`fail`, `resend-otp`). Helpers in `apps/web/server/api-fx.ts` (`fxRoute`). Wrong codes are 200 with `ok:false`. Push tokens: `POST/DELETE /api/v1/devices` (D-086). Images: `/api/v1/media/<key>` redirects to the bucket on Supabase (D-087).
- OpenAPI: `Op.form` documents multipart bodies. After schema changes regenerate the api-client; drift checks in `api-contract.ts` cover the staff types.
- Styling: NativeWind 4 + Tailwind 3.4 with `@gk/ui-tokens` (`tailwind.config.ts`, D-088). Strings: `t.mobile.*` in `packages/i18n`.
- Builds: `app.config.ts` (`APP_VARIANT`, `EAS_PROJECT_ID`), `eas.json` profiles development/preview/production with `EXPO_PUBLIC_API_BASE_URL`; EAS Update per channel, `runtimeVersion` = app version (D-090). Compile check: `npx expo export --platform android --platform ios` (with `EXPO_NO_TELEMETRY=1 CI=1`).
- E2E: `e2e/mobile-api.spec.ts` exercises the staff/agent/device/handoff endpoints with bearer tokens.

## How things are wired (Phase 9)

- Customer messages: `enqueueNotices(tx, [{userId, templateKey, payload, phone?}])` in `packages/core/src/notifications/enqueue.ts`, inside the business transaction. It fans out one outbox row per allowed channel (consent rules D-092). Never insert `notifications` rows directly, and never put plain codes in a payload; `queueNotice()` (fulfilment) wraps it.
- Sending: job `notifications-send` → `sendOutbox(db, {notifier, pepper, appUrl})` (SKIP LOCKED claims, backoff 1m/5m/30m/2h/6h, 6 attempts, D-093). Variables (`name, orderNo, shipmentNo, amount, storeName, collectBy, code, link, message`) are loaded at send time; add a new one in `send.ts` `loadVars` and in `TEMPLATE_VARIABLES`. `JobContext.notify()` gives the sender its deps (worker: `createNotifier(process.env)`; web: `notifyDeps()` in `server/services.ts`).
- Providers: `packages/notifications` (`createNotifier(env)`; MSG91 SMS/WhatsApp, Resend/SMTP email, Expo push, fake). Env `NOTIFY_SMS|WHATSAPP|EMAIL|PUSH`, `MSG91_AUTH_KEY`, `MSG91_WHATSAPP_NUMBER`, `RESEND_API_KEY`, `SMTP_URL`, `EMAIL_FROM`, `EXPO_ACCESS_TOKEN`.
- Templates: defaults in `packages/i18n/src/notifications.ts`, seeded into `notification_templates` without overwriting edits; admins edit at `/admin/notifications/templates`. A new message key needs a default template there.
- Preferences: `profiles.whatsapp_consent`, `marketing_sms_consent`, `email_updates`, `push_updates`; `getPreferences` / `updatePreferences` (audited). Web `/account`, REST `GET/PATCH /api/v1/me/preferences`, app Account tab.
- Reports: `packages/core/src/reports/` (`salesReport`, `offerReport`, `couponReport`, `refundsSummary`, `stockValuation`, `deadStock`, `fulfilmentSla`, `dashboardStats`, `listAudit`, `reportCsv`), definitions in D-094. They return `{columns: {key, kind}, rows, totals}`; labels come from `t.reports.columns`. Web: `/admin/reports` (+ `/admin/reports/csv`, same query string, via `server/reports.ts`), `/admin/audit`, `/admin/notifications`, dashboard `/admin`. Permissions `reports.read`, `audit.read`, `notifications.manage` (admins).
- E2E: `e2e/reports.spec.ts`.

## How things are wired (Phase 10)

- Security: `docs/SECURITY.md` (ASVS review, go-live checklist). CSP/HSTS/COOP headers in `apps/web/next.config.ts` (D-098). Client IP via `clientIpFromHeaders` (X-Real-IP, else last XFF hop). Grants under RLS in migration 0015 (D-099); `packages/core/test/rls-matrix.int.test.ts` checks every role against every table — extend it when adding a table.
- Performance: `docs/PERFORMANCE.md`; indexes in migration 0016. Images via `ProductImage` (next/image; `IMAGE_OPTIMIZATION=off` to disable, D-100). Budget: `pnpm --filter @gk/web lighthouse <base> [paths]` (4G, perf ≥ 0.9, LCP ≤ 2.5 s).
- Errors: Sentry only when `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` are set (`instrumentation.ts`, `instrumentation-client.ts`, tunnel `/api/monitoring`); scrub with `@gk/logger/scrub`. Report caught errors with `reportError()` (`server/report-error.ts`).
- Retention: `purgeExpiredData` (`packages/core/src/retention.ts`, job `data-retention`); periods in `docs/DATA-RETENTION.md`. Legal pages `/privacy`, `/terms` (strings `t.legal`, business details from `LEGAL_*` / `SUPPORT_*` env).
- Deploy: `deploy/README.md`. Vercel: `apps/web/vercel.json` (crons in UTC must match the IST worker schedule; `packages/jobs/test/vercel-crons.test.ts`). VPS: `deploy/vps/` (compose, `setup.sh`, `deploy.sh <tag>|rollback`, `backup.sh`, `restore.sh drill`), workflow `.github/workflows/deploy-vps.yml`. A new job needs a `vercel.json` cron too.
- Login (D-104): `AUTH_PROVIDER=app` (codes in `login_otps`, staff passwords in `user_credentials`, codes sent at once by `deliverLoginCode` in `server/auth.ts`). `CUSTOMER_LOGIN=phone|email|both`, but phone codes only once SMS is linked (D-166: `customerLogin()` / `phoneLoginOn()` in `server/services.ts`); email codes via `requestEmailOtp`/`verifyEmailOtp` (web form, REST `/auth/email-otp/*`, `/auth/methods`, app login).
- Provider keys (D-104): Admin → Integrations (`packages/core/src/integrations`, super admin, AES-GCM in `integration_settings`). Never build payments/shipping/notifier from env directly: web uses `await providers()` / `await payments()` etc. (`server/services.ts`), `await checkoutDeps()` / `await fulfilmentDeps()`; the worker refreshes from `integrationEnv` every 30 s. A new provider key = a field in `INTEGRATIONS` (format checks in its `check`). Razorpay (D-152): `checkKeys()` + "Test the Razorpay keys", `razorpayMode()` badge, webhook URL and `RAZORPAY_WEBHOOK_EVENTS` on the card.
- Vercel crons (D-105): `vercel.json` = Hobby (daily), `vercel.pro.json` = full schedule.
- Staff accounts in production: `pnpm --filter @gk/seed staff:grant <email|+91phone> <role> [locationCode]` (audited); never run the seed there.

## How things are wired (UI refresh, PWA)

- Staff panels: `PanelShell` (`components/panel-shell.tsx`) takes `groups` of `{href, label, icon}` (`NAV_ICONS` in `components/panel/nav-icons.tsx`): a dark sticky sidebar on wide screens, a slide-out menu on phones ("Open menu"). The store panel has no sidebar; its tabs are `PanelTabs` in `store/[loc]/layout.tsx`. Panel tables and titles are styled globally in `globals.css` (`.panel-content`). E2E: click nav links with `panelLink(page, name)`.
- Cart: `CartDrawer` (`components/cart/cart-drawer.tsx`) replaces the header cart link and is portalled to `<body>`. It opens on click and after any add (`openCartDrawer()`). Data comes from `app/actions/cart-drawer.ts` (`viewCart`, so the server still owns prices). `/cart` remains the full page.
- PWA (D-107): `app/manifest.ts`, `public/sw.js` (network-first pages, `offline.html` fallback, cache only `/_next/static` and `/icons`), `components/pwa/*` (registration, install banner, `PushToggle`). The service worker runs only in production builds.
- Web Push: browser subscriptions are `push_tokens` rows with platform `web` (`saveWebPushSubscription` etc. in `packages/core/src/notifications/web-push.ts`; actions in `app/actions/push.ts`). `packages/notifications` routes them through `createWebPush` when the VAPID keys are set (`WEB_PUSH_*`, also under Integrations). Push `data.link` is the web URL, `data.url` the app deep link.
- Cart and checkout (D-151): `CheckoutSteps` / `SecureNote` (`components/cart/checkout-steps.tsx`) on cart, checkout and pay pages; cart line stepper buttons submit `quantity`; phone `cart-bar` above the tab bar.
- Phone tab bar (D-140): `BottomNav` via `ShopTabs` (root layout); `useCartCount()` from `cart-drawer.tsx`, `MENU_OPEN_EVENT` from `mobile-menu.tsx`. Keep floating phone UI above `bottom-20`; wrap slide-in panels in `overflow-hidden` and make sideways scroll rows `relative`.
- Admin, store and delivery shell (D-141, D-142, D-146): `PanelShell` uses `data-panel="app"` (hides shop header/footer/tab bar) with `PanelTopBar` (search, panel switcher, view shop, log out); phone menu opens via `PANEL_MENU_EVENT`. Store panel: `/store` and `store/[loc]/layout.tsx` each render `PanelShell`; on phones E2E must reach its pages with `panelLink`.
- Quick view (D-142): `QuickView` on product cards → `quickViewAction` + `VariantPicker`. Listing filters (D-143): `listingFacets` / `scopeFacets` / `scopedSchools`; pass `available` to `Listing`. Slide-in panels (D-144): `w-3/4` on phones, shared ease curve, no backdrop blur.
- `sendSoon()` (`server/services.ts`) sends one outbox batch after the response; call it from any request that queues notices (it already runs in fulfilment actions, `fxRoute`, checkout and webhooks).

## How things are wired (marketing)

- Tables `hero_slides`, `sponsored_products`, `marketing_popups` (migration 0018, public read of active rows, D-108). Services in `packages/core/src/marketing/` (`saveHeroSlide`, `saveSponsoredProduct`, `savePopup`, `deleteMarketingItem`, `storeMarketingImage`; permission `marketing.write`, audited). Storefront reads `homeMarketing()` / `activePopups()`; product cards come from `listProducts({ids})`, so prices stay server-owned. Links must be site paths (`internalLinkSchema`).
- Web: admin `/admin/marketing` (+ `slides/[id]`, `popups/[id]`), actions in `app/admin/marketing-actions.ts` (call `marketingChanged()` after writes; reads are cached 30 s in `server/marketing.ts`). Home `MarketingHero` (slider + sponsored), `PopupHost` in the root layout; the client applies trigger and frequency cap and skips cart/checkout/account/staff pages.
- E2E: `e2e/marketing.spec.ts` (desktop only, since it changes shop-wide content).

## How things are wired (quick add, recommendations)

- `ProductCard.quickAddSkuId` is set for standard products with one active SKU; `QuickAdd` (`components/cart/quick-add.tsx`) posts it to `quickAddAction` (`app/actions/cart.ts`), which picks delivery or pickup on the server (D-109).
- `productRecommendations(db, productId, {pincode})` in `packages/core/src/catalog/recommendations.ts` → `{crossSell, related, similar}`; admin picks in `product_relations` (`addProductRelation` / `removeProductRelation`, `catalog.write`, audited) on `/admin/products/[id]`. Web `ProductRecommendations` (streamed under `/p/[slug]` and `/kits/[slug]`); REST `GET /api/v1/products/{slug}/recommendations`. E2E: `e2e/recommendations.spec.ts`.
- Card steppers (D-110): `quickAddToCart` / `quickRemoveFromCart` / `cartQuantities` in `packages/core/src/cart/quick.ts`; web `quickCartAction` + `components/cart/cart-quantities.tsx` (seeded by the header, `useCartQuantity`); REST `POST /api/v1/cart/quick`, `GET /api/v1/cart/quantities`. Listing filters on phones: the floating Filters button in `FilterPanel` hides while scrolling down (`useShowOnScrollUp`), and the listing has bottom padding for it. App: `lib/cart-quantities.ts`, `components/quick-add.tsx`, `components/recommendations.tsx` (product and kit screens).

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

## How things are wired (users, site content, sign-up)

- Users and roles (D-114): `packages/core/src/admin/users.ts` (`listUsers`, `getUser`, `createStaffAccount`, `setStaffPassword`, `setUserBlocked`, `grantRole`, `revokeRole`; permission `users.manage`, admin roles only by a super admin, audited). Web `/admin/users` + `/admin/users/[id]`, actions in `app/admin/users-actions.ts`. Schemas in `packages/validators/src/users.ts`.
- Site content (D-113): settings key `site_content` (`siteContentSchema` in `packages/validators/src/content.ts`); `getSiteContent` / `saveSiteContent` in `packages/core/src/content/` (`content.write`). Web reads `siteContent()` / `legalDetails()` (`server/legal.ts`, cached 30 s; call `siteContentChanged()` after writes). Admin `/admin/content`; footer, `/privacy`, `/terms`, `/policies/[slug]` use it.
- Sign-up (D-112): `/signup` (email code, then `completeSignup` in `packages/core/src/account/signup.ts`); actions `requestSignupOtpAction` / `verifySignupAction` in `app/actions/auth.ts`. Customer login `/login` has no staff tab; staff use `/staff/login` (footer link), and `requirePanel` / `proxy.ts` redirect there.
- E2E: `e2e/users-content.spec.ts`; `staffLogin` uses `/staff/login`.

## How things are wired (locations, slugs, removal, pickup mode)

- Locations (D-115): `createLocation` in `packages/core/src/admin/locations.ts` (`locations.write`; code, pincode row, pickup hours and city pickup area made for you). Admin `/admin/locations` add form, `createLocationAction`.
- Slugs (D-116): `slugify()` in `@gk/validators`, `autoSlug(ctx, kind, name, excludeId)` in `packages/core/src/admin/slug.ts`; forms use `SlugField` (`components/admin/slug-field.tsx`), actions call `slugFor()`.
- Removing users (D-117): `removeUser` in `packages/core/src/admin/users.ts` (delete in a savepoint, anonymise on FK error 23503); `removeUserAction`.
- Pickup mode (D-118): cookie `gk_mode` (`shopMode()` / `setShopModeCookie` in `server/location.ts`, `setShopModeAction`). `listingQuery(raw, shopMode)` turns it into `mode=pickup` unless the URL has a mode (`any` = no filter). `quickAddToCart({prefer})`, `AddToCart preferPickup`. Stores near a pincode: `pickupStoresNear()`; cart pickup addresses: `CartView.pickupStores` (`ShipmentList` renders them).
- App sign-up (D-119): `apps/mobile/app/signup.tsx` → `POST /api/v1/auth/signup` (`signupVerifyInput`).
- App pickup mode (D-120): `useLocation()` in `apps/mobile/lib/location.tsx` has `mode`/`setMode`/`stores` (`GET /api/v1/location/pickup-stores`); listings add `mode=pickup`, `PickupBanner`, `quickCart(…, prefer)`, `defaultChoice(a, preferPickup)`.
- Device position → pincode (D-121): `resolveLocationFromPoint` adds geocoded pincodes it lacks (rounded coords) and uses the nearest known one only within `NEAREST_PINCODE_MAX_KM` (10). `geo()` in `server/services.ts` is async and part of `providers()`; Google key under Integrations (`googlemaps`).
- E2E: `e2e/batch2.spec.ts`.

## How things are wired (shop name and logo)

- D-122: settings key `site_brand` (`siteBrandSchema` in `packages/validators/src/content.ts`); `getSiteBrand` / `saveSiteBrand` / `checkLogo` in `packages/core/src/content/brand.ts` (`content.write`, logo bytes in the DB, ≤ 256 KB, PNG/JPEG/WebP). Web: `siteBrand()` / `savedBrand()` (`server/brand.ts`, cached 30 s; call `brandChanged()` after writes), logo route `/brand/logo?v=`, `BrandMark` / `DefaultMark` (`components/panel/brand-mark.tsx`). Use `siteBrand().name` instead of `t.app.name` in UI. REST `GET /api/v1/site/brand`; app `useBrand()` / `BrandTitle`.
- Icons: favicon `app/icon.png`, `public/icons/*`, `apps/mobile/assets/*` are rendered from the `DefaultMark` drawing; bump `VERSION` in `public/sw.js` when they change.
- E2E: `e2e/branding.spec.ts` (desktop only).

## How things are wired (catalogue lists, book fields, packed kits)

- Lists (D-123): `catalog_terms` (kinds `board`, `stream`, `subject`, `medium`, `publisher`, `section`; `CATALOG_TERM_KINDS` in `@gk/validators`) + `product_terms`. Services in `packages/core/src/catalog/terms.ts` (`saveTerm`, `deleteTerm`, `listTerms`, `termFacets`, `replaceProductTerms`, `syncTextTerms`; `catalog.write`, audited). Product/kit inputs take `termIds` (form) or, from CSV, the board/subject/language text; that text is always re-derived from the tags. Classes stay grades −2…12.
- Filters: `ListFilters.terms` (`{kind: slug}`); query params `board, stream, subject, medium, publisher, section`. Web `catalogFacets()` in `server/categories.ts` (30 s cache; call `catalogListsChanged()` after catalogue writes) → `Listing facets`. REST `GET /api/v1/catalog/filters`. App: filter chips in `components/product-list.tsx`, details via `lib/facts.ts`.
- Admin: `/admin/lists` (actions `app/admin/lists-actions.ts`), `TermPicker` on product and kit forms; book fields `author`, `isbn`, `edition`. Product pages use `ProductFacts` (tags link to `/search?<kind>=<slug>`).
- Packed kits (D-124): `kits.stock_mode = 'packed'`, no components, own stock (ledger kind `standard`), fixed price, `kits.contents` lines; `KitConfigurator contents`. Seed: Class 11 books with streams, `kit-blr-north-11-pcm-lab`.
- E2E: `e2e/academic.spec.ts`.

## How things are wired (pickup first, delivery QR, school filter)

- Pickup first (D-125): `shopMode()` (`server/location.ts`) is `pickup` when there is no `gk_mode` cookie and `hasPickupStore(pincode)`; `setShopModeCookie` stores both choices. `switchCartFulfilment(db, owner, {to, pincode})` (`packages/core/src/cart/switch.ts`) moves lines; location actions call it (`pickupFirst`), as do `setShopModeAction`, `switchFulfilmentAction` and `POST /api/v1/cart/fulfilment`. `CartView.switchOptions` (`toDelivery` / `toPickup`: lines, shipping after the switch) → `FulfilmentSwitch` (cart, checkout) and the app's `SwitchCard`. App: `useLocation()` keeps `chosen` and auto-picks pickup where stores exist.
- Delivery QR (D-126): `deliveryQrPayload` / `deliveryCodeFrom` in `packages/core/src/fulfilment/verify.ts` (used by `completeDelivery`; `deliverFieldsSchema` accepts the QR text). Web `QrScanButton` (`components/fulfilment/qr-scan.tsx`, BarcodeDetector or jsQR) on `/agent/[shipmentId]`; app `parseDeliveryScan` + `Scanner` on the agent drop screen. `Permissions-Policy: camera=(self)`.
- School filter (D-127): `filterSchools()` in `server/categories.ts` → `Listing schools`; app chips in `components/product-list.tsx`.
- Tests: `packages/core/test/cart-switch.int.test.ts`, `e2e/pickup-first.spec.ts`, QR steps in `e2e/fulfilment.spec.ts`.

## How things are wired (growth features, SEO)

- Core `packages/core/src/growth/`: `booklists.ts` (admin CRUD, CSV, early bird, `publishedBooklists`, `booklistDetail`, `addBooklistToCart`, pre-orders, `preorderDemand`, `releasePreorders`), `slots.ts` (`pickupSlots`, `bookPickupSlot`, `storeDay`, `setStoreCapacity`), `loyalty.ts` (`loyaltySummary`, `awardOrderPoints`, `reverseRefundPoints`, `redeemPoints`, `recordReferral`), `family.ts`, `refill.ts` (job `refill-reminders`), `insights.ts` (forecast and growth reports, `partnerDashboard`, `checkoutAddonIds`). Shop settings: `admin/shop-settings.ts` (`settings.write`). Decisions D-128 to D-136.
- Web: shopper `/booklists`, `/account/{rewards,children,preorders}`, slot picker on the order page, cart add-ons and `PersonaliseForm`, referral route `/r/[code]` (cookie `gk_ref`, `server/referral.ts`, claimed after login); actions `app/actions/growth.ts`. Admin `/admin/{booklists,refills,settings,partner}` (`app/admin/growth-actions.ts`); store `/store/[loc]/today`; partner panel `/partner` (role `school_partner`, `partnerSchoolIds`).
- Pay at store (D-134): payment mode `pay_at_store`, settings `pay_at_store_enabled` / `pay_at_store_max_paise`; the pickup desk collects with `confirmPickupHandover(…, {payment})`.
- SEO (D-137): `site_brand.favicon` + `site_brand.seo` (`siteSeoSchema`), `saveSeoAction`; `server/seo.ts` (`siteSeo`, `absoluteUrl`, `productJsonLd`, `breadcrumbJsonLd`, `siteJsonLd`, `metaDescription`), `components/seo/json-ld.tsx`, `app/robots.ts`, `app/sitemap.ts` (`sitemapEntries`). New public pages need a canonical URL and a sitemap entry; private areas get `robots: { index: false }` (panel layouts already do).
- REST (app): `/booklists[/{id}[/cart|/preorder]]`, `/me/preorders[/{id}]`, `/me/children[/{id}]`, `/me/rewards[/redeem]`, `/me/shipments/{id}/slots`, `/checkout/payment-options`; schemas in `packages/validators/src/growth.ts`. App (D-138): `app/booklists/*`, `app/rewards.tsx`, `app/children.tsx`, `app/preorders.tsx`, `components/slot-picker.tsx`, `paymentChoices` / `defaultBooklistPicks` in `lib/logic.ts`; strings reuse `t.growth.*`.
- App look (D-139): build screens from `components/ui.tsx` (`Card`, `Button icon=`, `GradientPanel`, `ActionTile`, `SectionHeader`, `Skeleton`, `Icon`); `lib/themes.ts` (`GRADIENTS`, `TILE_TONES`), `lib/haptics.ts` (`tap`, `success`). Home slides and promoted products come from `GET /api/v1/home` (`components/hero-slider.tsx`, `appRouteForSitePath`). Native deps `expo-linear-gradient`, `expo-haptics`, `@expo/vector-icons` need a new dev/store build.
- Seed: booklists for Class 1 (BLR North) and Class 5 (BLR South), own-brand notebook, name labels and covering service (stocked by `GROWTH_PRODUCTS` receipts), slots at GK-BLR-N, growth settings. E2E: `e2e/growth.spec.ts`.

## How things are wired (free delivery bar, buy again)

- D-153: `ShippingFee.freeAbovePaise` / `QuoteShipment.freeAbovePaise` → `freeDeliveryHint(quote)` → `CartView.freeDelivery` → `FreeDeliveryBar` (cart page, drawer) and the app cart.
- D-154: `reorderToCart` / `childBooklists` (`packages/core/src/growth/reorder.ts`); `reorderAction`, `ReorderCard`, `ChildReorder`; REST `/orders/{orderNo}/reorder`, `/me/children/lists`.
- D-155: UPI desk QR: `upiPayUri` / `isUpiVpa` (`@gk/payments`), `pickupUpiUri` (core shop settings, keys `upi_vpa`, `upi_payee_name`); web `PickupDesk` (`upi-qr`), app pickup screen (`PickupMatch.upiUri`, handover `payment`).
- D-156: payment links (`packages/core/src/fulfilment/payment-links.ts`, table `payment_links`); web `/pay/[token]`, `app/actions/payment-links.ts`, `PaymentLinkCard`; REST `POST /shipments/{id}/payment-link`; templates `payment.link`, `payment.received`. `shipmentDue` is the one source of "what a pay-at-store shipment owes". `ensureDefaultTemplates` adds missing built-in templates at send time.
- D-157: cart reminders (`packages/core/src/growth/cart-reminders.ts`: `getCartReminderSettings`, `saveCartReminderSettings(ctx, input, linked)`, `runCartReminders`; job `cart-reminders`; template `cart.reminder`; `carts.reminded_at`). `linkedChannels(notifier)` = channels with a real provider; `Notice.channels` / `Notice.nudge` narrow the fan-out. Admin card on `/admin/settings` (`saveCartRemindersAction`).
- D-158: gift cards / credit notes (`packages/core/src/credits/`: `issueCredit`, `voidCredit`, `listCredits`, `creditDetail`, `checkCredit`, `holdCredit`, `releaseCreditHolds`, `reholdCredit`, `refundToCredit`; tables `store_credits`, append-only `store_credit_moves`; `checkout_sessions.credit_paise`, provider charged `total − credit`). `StartCheckoutInput.creditCode`; REST `POST /checkout/credit`; admin `/admin/credits`; permission `credits.manage`.
- D-159: click guard + activity bar (`components/activity/activity-tracker.tsx` in the root layout; `data-gk-pending`, `data-no-guard`; CSS `.gk-activity`). App: `Button` takes a promise-returning `onPress`; `lib/activity.ts` + `components/activity-bar.tsx`.
- D-160: back-orders. `skus.backorder_days` → `ItemAvailability.backorderDays`, options with `backorder` → allocator splits the shortfall into a `…:backorder` shipment (`PlanShipment.backorder`, `PlanPart.backorder`, no fee) → `awaiting_stock`, nothing reserved → `fillBackorders(inv, {locationIds, skuIds})` (call it from any new stock-in path) / job `backorder-fill` → `confirmed`. Prepaid only. `backorderDemand()` on the store reorder page. E2E `e2e/backorders.spec.ts`.
- D-161: daily payment check. `runPaymentCheck(db, {provider, date?})` in `packages/core/src/payments/check.ts` (pure `comparePayments`; `listPaymentChecks` / `getPaymentCheck`, permission `payments.check`), table `payment_checks`, job `payment-check` (07:20 IST). Providers may offer `listPayments` / `listRefunds` (Razorpay does; fake doesn't → our records only). Admin `/admin/payment-check` (`runPaymentCheckAction`), dashboard notice. It only reports. E2E `e2e/payment-check.spec.ts`.
- D-162: till close. `packages/core/src/fulfilment/till.ts` (`tillExpected`, `tillDay`, `closeTill`, `tillOverview`, `reviewTillClose`, `unreviewedTillShortfalls`; permission `tills.review`), table `till_closes`. Web store `/store/[loc]/till`, admin `/admin/tills`, actions `app/actions/till.ts`, dashboard notice. E2E `e2e/till.spec.ts`.
- D-163: GST returns. `gstReturn(ctx, {month, gstin})` / `gstCsv(r, section)` / `placeOfSupply()` in `packages/core/src/reports/gst.ts` (B2CS, B2CL, HSN with shipping as SAC 996812, document summary; returns netted in the refund month). Web `/admin/gst` + `/admin/gst/csv?section=`, `server/gst.ts`. E2E `e2e/gst.spec.ts`.
- D-164: queue tokens. `packages/core/src/fulfilment/queue.ts` (`takeQueueToken`, `myQueueToken`, `issueQueueToken`, `queueBoard`, `callNextToken`, `updateQueueToken`, `serveTokenForShipment` called in the handover tx), table `queue_tokens`. Web store `/store/[loc]/queue` (+ `/display`), actions `app/actions/queue.ts`, `QueueCard` + `AutoRefresh` (`components/queue/`) on the order page; REST `/me/shipments/{id}/queue-token`; app `components/queue-card.tsx`. E2E `e2e/queue.spec.ts`.
- D-165: delivery windows. `packages/core/src/growth/delivery-slots.ts` (`deliverySlots` returns a `SlotPlan`, `bookDeliverySlot`, `setDeliveryWindows` / `getDeliveryWindows` / `parseWindows`, `windowLabel`); `locations.delivery_windows`, `delivery_window_capacity`, `shipments.delivery_slot_start/end`; `FulfilmentRow.deliverySlotStart/End`, `agentDrops` sorted by window. Web: settings card on `/store/[loc]/today` (`saveDeliveryWindowsAction`), `SlotPicker kind="delivery"` on the order page (`bookDeliverySlotAction`), window groups on `/agent`; REST `/me/shipments/{id}/delivery-slots`; app `SlotPicker kind`, `groupByWindow` in `lib/logic.ts`. E2E `e2e/delivery-slots.spec.ts`.
- D-167: uniform size exchanges. `packages/core/src/fulfilment/exchanges.ts` (`exchangeOptions`, `requestExchange` holds the new size, `completeExchange` / `deskExchange` at the store, `cancelMyExchange`, `cancelExchangeAtStore`, `expireExchanges` in the `pickup-expiry` job, `storeExchanges`, `exchangeTakings`), table `size_exchanges`, ledger ref `exchange`. Dearer size: cash/UPI at the desk (in `tillExpected`); cheaper: `insertCredit` credit note; differences in `gstReturn`; exchanged units are not returnable. Web: `ExchangeCard` on the order page (`app/actions/exchanges.ts`), store `/store/[loc]/exchanges`; REST `/orders/{orderNo}/exchanges`, `/me/exchanges/{id}/cancel`; app `components/exchange-card.tsx`. E2E `e2e/exchanges.spec.ts`.
- D-168: back-in-stock alerts. `packages/core/src/growth/stock-alerts.ts` (`watchStock`, `cancelStockAlert`, `watchingSkus`, `myStockAlerts`, `runStockAlerts`, `inStockNow`), table `stock_alerts`, job `stock-alerts`, template `stock.back`. Web: `StockAlertButton` via `VariantPicker alerts` on `/p/[slug]`, list on `/account`, actions `app/actions/stock-alerts.ts`, `stockAlertsSoon()` after store stock-in actions; REST `/me/stock-alerts[/{id}]`; app `components/stock-alert.tsx`. E2E `e2e/stock-alerts.spec.ts`.
- D-169: class list share. `packages/core/src/growth/booklist-share.ts` (`booklistShare`, `shareMessage`, `ensureBooklistShareCode`, `openBooklistShare`, `isLinkPreview`, `listShareLinks`), columns `booklists.share_code` / `share_opens`. Web: short link route `/l/[code]`, `SharedListBanner` (`?shared=1`, `fillSharedListAction`), `ShareButtons` / `ShareListsCard` on the booklist page, `/admin/booklists` and `/partner`; REST `GET /booklists/{id}/share`; app share on the booklist screen. E2E `e2e/booklist-share.spec.ts`.
- D-170: pack ahead. `packages/core/src/growth/pack-ahead.ts` (`packAheadBoard`, `packPreorder` reserves at the school's store, `unpackPreorder`, `releasePack` on cancel/convert, `expirePacks` in the `pickup-expiry` job, setting `preorder_hold_days`), table `preorder_packs`, ledger ref `preorder`. Web store `/store/[loc]/pack-ahead` (`app/actions/pack-ahead.ts`, `PrintButton`, `[data-print-area]`), packed note on `/account/preorders`. E2E `e2e/pack-ahead.spec.ts`.
- D-171: performance. `storePerformance` / `agentPerformance` in `packages/core/src/reports/performance.ts` (admins, or a manager with `locationId`); report kinds `storeperf`, `agentperf`; column kind `minutes`; store `/store/[loc]/performance`. E2E `e2e/performance.spec.ts`.
- D-172: size guide. `sizeSuggestions` / pure `suggestSizes` (`packages/core/src/growth/size-guide.ts`, setting `size_step_months`); `VariantPicker sizeHints` preselects; REST `/products/{slug}/size-guide`; app `components/size-guide.tsx`. E2E `e2e/size-guide.spec.ts`.
- D-173: counter sales. `packages/core/src/fulfilment/counter.ts` (`counterLookup`, `counterQuote`, `counterSale` (idempotent key, `placeOrder({counter:true})`, store payment, quiet transitions to delivered), `counterSales`, `setSkuBarcode`, `WALKIN_USER_ID`); `orders.channel`; `TransitionInput.quiet`; template `counter.receipt`. Web store `/store/[loc]/counter` (+ `/labels`, `lib/code128.ts`), `components/counter/*`, actions `app/actions/counter.ts`. E2E `e2e/counter.spec.ts`.
- D-174: help requests. `packages/core/src/support/help.ts` (`openHelpRequest`, `replyToHelpRequest`, `resolveMyHelpRequest`, `myHelpRequests`, `helpQueue`, `helpDetail`, `answerHelpRequest`, `openHelpCount`; permission `help.manage`), tables `help_requests`, `help_messages`, template `help.reply`. Web `HelpCard` on the order page, store `/store/[loc]/help[/id]`, admin `/admin/help[/id]`, actions `app/actions/help.ts`; REST `/orders/{orderNo}/help`, `/me/help/{id}/messages|resolve`; app `components/help-card.tsx`. E2E `e2e/help.spec.ts`.
- D-175: stock balancing. `planBalance` / `needOf` / `surplusOf` (pure), `balanceSuggestions`, `acceptBalanceSuggestion` (→ `requestTransfer`) in `packages/core/src/inventory/balance.ts`; web admin `/admin/transfers/balance`, store `/store/[loc]/balance` (managers), `components/inventory/balance-list.tsx`, `app/actions/balance.ts`. E2E `e2e/balance.spec.ts`.
- D-176: smart search. Pure `parseQuery` / `planQuery` / `planTsQuery` / `correctWord` / `BUILTIN_SYNONYMS` (`packages/core/src/catalog/query-words.ts`); `smartSearch` / `understandQuery` / `searchWordsChanged` (`catalog/search.ts`, default provider); `ListResult.searchNote`. Log and words: `logSearch`, `searchReport`, `saveSearchSynonym`, `deleteSearchSynonym` (`catalog/search-log.ts`), tables `search_synonyms`, `search_queries`. Web `/search` note, admin `/admin/search` (`app/admin/search-actions.ts`), dashboard notice `searchGaps`. E2E `e2e/search.spec.ts`.
- D-177: brands. `packages/core/src/catalog/brands.ts` (`listBrands`, `getBrand`, `saveBrand(ctx, input, logoKey?)`, `deleteBrand`, `storeBrandLogo`, `brandOptions`, `brandBySlug`, `brandById`, `shopBrands`, `resolveProductBrand` used by `writeProduct`); tables `brands` (public) and `brand_suppliers` (admins only, never in API responses); `products.brand_id` with `brand` text kept equal to the brand name; `ListFilters.brand` (`?brand=<slug>`); `ProductDetail.brandInfo`. Web admin `/admin/brands[/id]` (`app/admin/brands-actions.ts`, `components/admin/brand-form.tsx`), brand select on the product form, brand link + maker rows in `ProductFacts`, brand header on `/search?brand=`; app `lib/facts.ts`. E2E `e2e/brands.spec.ts`.
- D-178: purchase orders. `packages/core/src/inventory/purchase-orders.ts` (`poSuggestions`, `createPurchaseOrder`, `sendPurchaseOrder`, `receivePurchaseOrder` via `receiveLines`, `closePurchaseOrder`, `purchaseOrderDetail`, `supplierPerformance`, `latePurchaseOrders`), tables `purchase_orders`, `purchase_order_items`, `purchase_receipts.po_id`. Web store `/store/[loc]/purchase-orders[/id[/pdf]]`, admin `/admin/purchase-orders`, actions `app/actions/trade.ts`; PDFs via `renderItemListPdf` (`@gk/documents`). E2E `e2e/trade.spec.ts`.
- D-179: write-offs. `packages/core/src/inventory/write-offs.ts` (`requestWriteOff`, `decideWriteOff` → `damage` move, ref `write_off`; `oldEditionStock`, `pendingWriteOffs`, `writeOffReport`), table `stock_write_offs`. Web store `/store/[loc]/write-offs`, admin `/admin/write-offs`; notices on the store Today page.
- D-180: bulk quotes. `packages/core/src/bulk/quotes.ts` (`requestBulkQuote`, `quoteBulk`, `acceptBulkQuote` → `placeOrder` with `agreedUnitPricePaise`/`noOffers`, `saveInstitutionAccount`, `recordBulkPayment`, `openBulkRequests`, `overdueBulkCount`; permission `bulk.manage`), tables `institution_accounts`, `bulk_quotes`, `bulk_quote_items`, payment mode `on_account`, GST section `b2b`, template `bulk.quoted`. Web `/bulk`, `/account/bulk[/id[/pdf]]`, admin `/admin/bulk[/id]`, actions `app/actions/bulk.ts`.
- D-181: wishlists. `packages/core/src/growth/wishlist.ts` (`addToWishlist`, `removeFromWishlist`, `myWishlist`, `wishlistsWith`, `shareWishlist`, `openSharedWishlist`, `runWishlistOffers`; job `wishlist-offers`; template `wishlist.offer`), tables `wishlist_items`, `wishlist_shares`. Web `WishlistButton` on `/p/[slug]`, `/account/wishlist`, `/w/[code]`, actions `app/actions/wishlist-reviews.ts`; REST `/me/wishlist[/{itemId}|/share]`; app `components/wishlist-heart.tsx`, `app/wishlist.tsx`.
- D-182: reviews. `packages/core/src/catalog/reviews.ts` (`reviewEligibility`, `submitReview`, `deleteMyReview`, `productReviews`, `reviewQueue`, `moderateReview`, `pendingReviewCount`; permission `reviews.manage`), table `product_reviews`, `products.rating_count/rating_sum` → `ProductDetail.rating`, sort `rating`, JSON-LD `aggregateRating`. Web `components/reviews/*` on `/p/[slug]`, admin `/admin/reviews`; REST `/products/{slug}/reviews`, `/me/reviews/{id}`; app `components/reviews.tsx`.
- D-183: Razorpay prefill from `payerContact` (`checkout/contact.ts`; `checkoutContact`, `paymentLinkPhone`). Pickup codes are shown and sent (`pickup.code`, queued in `transition()`) only at `ready_for_pickup`; delivery codes only while `out_for_delivery` (own delivery, not couriers). Code emails embed a QR from `GET /api/v1/codes/qr?t=` (`codeQrToken` / `codeQrPayload` in `fulfilment/code-qr.ts`; signed shipment id, never the code).
- D-184: HSN optional (`optionalHsnSchema`; `products.hsn_code`, `order_items.hsn_code` nullable). Blank HSN lines group on one row per rate in the GST HSN summary.
- D-185: `ChipChecks` (`components/admin/chip-checks.tsx`) for schools/classes on product and kit forms; kits take `schoolIds` (first = `kits.school_id`). Customer emails: `emailLayout()` (`core/src/notifications/email-layout.ts`) → `renderEmailHtml(…, layout)`; strings `EMAIL_TEXT`. Invoice columns in `renderInvoicePdf` use `{x, r}` bounds with `Writer.fit`.
- D-186: class levels are admin-named (`class_levels` setting; `getClassLevels` / `saveClassLevels` / `classLevelUse` in `core/src/catalog/class-levels.ts`; admin `/admin/classes`). Server pages that show class names must `await classesReady()` (`server/classes.ts`) before using `gradeLabel()` / `activeGrades()` / `gradeOptions()`; app `useClassLevels()`. Grades range `GRADE_MIN..GRADE_MAX` (-5..20).
- D-187: look and discovery. Motion: `lib/fx.ts` (`flyToCart`, `setFlySource`, `confetti`; `data-fly-source`/`data-fly-image`/`data-cart-target`), `RevealOnScroll` (`data-reveal`), `<ViewTransition name="product-<id>">` on cards and the gallery, skeleton `loading.tsx` (`components/catalog/skeletons.tsx`). Search: `searchSuggestions` / `popularSearches` / `recentOrderCount` / `featuredReviews` (`core/src/catalog/discovery.ts`), `SearchBox` (`components/nav/search-box.tsx`), REST `/search/suggest`. Product page: `ProductGallery`, `StickyBuyBar`, `TrackView`, `CompareButton`, `CompareTray`, `RecentlyViewed` (`lib/shelf.ts`, ids only, cards via `shelfCardsAction`), `/compare`. Kit finder: `core/src/growth/kit-finder.ts`, `/kit-finder`, REST `/kit-finder`. Deals and prizes: `core/src/growth/fun.ts` (`getFunSettings`, `saveFunSettings`, `dealOfTheDay`, `scratchStatus`/`revealScratch`, `spinStatus`/`spinWheel`, `myPrizes`, `prizeStats`), table `prize_draws`, admin `/admin/deals`, web `DealOfDay`, `ScratchCard`, `SpinHost` (`components/discover/*`), REST `/deals/today`, `/prizes/spin`, `/orders/{orderNo}/scratch`, `/me/prizes`. App: `components/{search-suggest,deal-card,recently-viewed,prize-card}.tsx`, `app/kit-finder.tsx`, `lib/recent.ts`. E2E `e2e/discover.spec.ts`.
