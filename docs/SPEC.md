# Gurukulam Store — Claude Code Build Prompt

> How to use: put this file in an empty repo as `docs/SPEC.md`, open Claude Code in that folder, and paste the **Kickoff prompt** in section 0. Build one phase at a time and review each before moving on.

---

## 0. Kickoff prompt (paste into Claude Code)

```
You are the lead engineer on "Gurukulam Store", an education-focused e-commerce platform
(web + Android + iOS) that sells books, stationery, uniforms/dress, and educational kits to
students. The full specification is in docs/SPEC.md. Read it fully before doing anything.

Rules for this engagement:
1. Start in plan mode. Produce: (a) the monorepo structure, (b) the full database schema
   (tables, enums, indexes, RLS policies), (c) the order/shipment state machines, and
   (d) a phase-by-phase task list mapped to section 11 of the spec. Wait for my approval.
2. Create a CLAUDE.md at the repo root that records the stack, conventions, commands,
   and the domain rules from the spec, and keep it updated as decisions are made.
3. Build ONE phase at a time. At the end of each phase: run typecheck, lint, and tests,
   seed demo data, and give me a short checklist of what to test manually.
4. All money, stock, discount, and status logic runs on the server, inside DB transactions.
   Never trust prices, discounts, or availability sent from the client.
5. Keep the app portable: it must run on Vercel + Supabase now and on an Ubuntu 24.04 VPS
   (2 vCPU, 8 GB RAM) later with zero code changes, only env vars.
6. If something in the spec is ambiguous, list your assumption in docs/DECISIONS.md
   and continue; ask me only when a wrong guess would be expensive to undo.

Begin with step 1.
```

---

## 1. Product summary

Gurukulam Store sells education-related products (books, stationery, school dress/uniforms, educational kits, and anything else for students).

Inventory lives in two kinds of locations:
- **Central warehouse(s)**: ship anywhere we serve.
- **School stores**: each Gurukulam school acts as a mini-warehouse for its city. It supports in-store pickup, local delivery by our own staff, and dispatch through third-party couriers.

When a user opens the website or app, we detect their location and show only products that can be delivered to that location. For each item we also show which fulfilment modes are available:
- If the item is in stock at a store in the user's city, the user can choose **Store pickup** or **Home delivery**.
- If the item is only in another city's store or the central warehouse, only **Home delivery** is offered.

---

## 2. Tech stack (use latest stable versions)

| Layer | Choice | Notes |
|---|---|---|
| Monorepo | Turborepo + pnpm workspaces | `apps/web`, `apps/mobile`, `packages/*` |
| Web (storefront + admin + store panel) | Next.js (App Router, TypeScript, Server Actions + Route Handlers) | Use `output: 'standalone'` so the same build runs on Vercel and in Docker |
| Mobile | Expo (React Native, Expo Router, TypeScript) | Customer app; delivery-agent and store-staff screens behind role checks |
| UI | Tailwind CSS + shadcn/ui on web, NativeWind on mobile | Shared design tokens in `packages/ui-tokens` |
| DB | PostgreSQL (Supabase) | |
| ORM / migrations | Drizzle ORM + drizzle-kit | SQL migrations are checked in. Do not rely on Supabase dashboard edits |
| Auth | Supabase Auth: phone OTP (primary), email + password (staff), Google (optional) | Wrap it in `packages/auth` so it can be swapped |
| Storage | Supabase Storage behind a `packages/storage` interface | S3-compatible adapter for the VPS later (e.g. MinIO or Cloudflare R2) |
| Validation | Zod schemas in `packages/validators`, shared by web, mobile, and API | |
| API for mobile | REST under `apps/web/app/api/v1/*` with an OpenAPI spec | Typed client generated into `packages/api-client` |
| Payments | Razorpay (UPI, cards, netbanking, wallets) | Webhooks with signature verification and idempotency. COD behind a feature flag |
| Shipping | Shiprocket + Delhivery via a `ShippingProvider` adapter interface | Webhooks plus polling fallback |
| SMS / WhatsApp / OTP | MSG91 (or similar) behind a `NotificationProvider` interface | Email via Resend/SMTP |
| Maps / geocoding | Browser Geolocation + reverse geocoding (Google Maps or OpenStreetMap Nominatim) behind an interface | |
| Background jobs | DB-backed job queue (pg-boss) | Vercel Cron triggers a route on Vercel; a worker process runs it on the VPS |
| Testing | Vitest (unit), Playwright (web E2E), seed scripts | |
| Observability | Sentry + structured logs (pino) | |

Timezone: store all timestamps in UTC and evaluate all business rules (offers, coupon validity, reports) in **Asia/Kolkata**. Currency: INR, stored as integer paise.

---

## 3. Users and roles

- **Customer**: student or parent. Can browse, buy, track orders, use pickup codes, and save multiple addresses. Optional student profile (name, school, class) for "shop by school and class".
- **Store staff** (per school store): sees that store's orders, packs them, verifies pickup codes, manages local delivery assignments, and performs stock counts.
- **Store manager**: everything store staff can do, plus stock adjustments and inter-store transfer requests for their store.
- **Delivery agent** (our own staff, per store): sees assigned deliveries, verifies customer OTP, runs the open-box flow, and captures proof of delivery.
- **Central admin**: catalog, pricing, offers, coupons, all inventory, all orders, shipping, refunds, and reports.
- **Super admin**: users, roles, locations, and settings.

Enforce roles with Postgres RLS **and** server-side checks. Store-scoped users must only see data for their own store(s).

---

## 4. Locations and serviceability

### Entities
- `locations`: type (`central_warehouse` | `school_store`), name, address, city, state, pincode, lat/lng, GSTIN, active, pickup_enabled, pickup hours, local_delivery_enabled.
- `location_service_areas`: which pincodes or cities a location can serve, and how (`pickup`, `own_delivery`, `courier`). Own-delivery is limited to the store's city (configurable pincode list or radius in km). Central warehouses serve by courier to all serviceable pincodes.
- `pincodes` reference table: pincode, city, district, state, lat/lng. Seed from a public India pincode dataset.

### Location detection (web and app)
1. On first visit, ask for geolocation, reverse-geocode it, and resolve the pincode and city.
2. If the user denies permission or detection fails, show a pincode-entry modal. You may use an IP-based city guess only as a prefill.
3. Logged-in users default to their saved default address.
4. Keep the chosen location in a cookie (web) or secure storage (app). A header chip such as "Delivering to 560001, Bengaluru · Change" lets the user change it at any time.

### Availability resolution (server-side, cached briefly)
For a product (or kit) and a user pincode, compute:
- `pickup_locations`: stores in the user's city with pickup enabled and sellable stock.
- `delivery_options`: the cheapest or fastest fulfilling location among the user-city store (own delivery), other stores (courier), and central (courier). Include an ETA estimate.
- Listing and search show only products with at least one option. Each card shows badges: "Pickup today at <School>" or "Delivery in X–Y days".

Write this as a single well-tested function, `resolveAvailability(items[], pincode)`, that the catalog, cart, and checkout all use.

---

## 5. Catalog

- **Categories** (nested): Books, Stationery, Dress/Uniforms, Educational Kits, and others. Admin-managed.
- **Products** with **variants (SKUs)**: for example, a uniform shirt varies by size and colour, and a book varies by edition or medium. Each SKU has a price (MRP and selling price), HSN code, GST rate, weight and dimensions (for shipping), images, and attributes. Tag products with school, class/grade, board, subject, and language.
- **Kits / bundles**: a kit is a sellable item made of component SKUs with quantities, for example "Class 5 CBSE Kit – Gurukulam Bengaluru". Support:
  - **Virtual kits**: stock = min over components of (component stock ÷ quantity) at a location. Selling a kit reserves the components.
  - **Pre-assembled kits** (optional per kit): the kit has its own stock, created by an "assemble" action that consumes component stock.
  - Kit pricing is either a fixed kit price or the sum of components minus a kit discount.
  - Optional components the customer can deselect (for example, "already have the atlas"), with the price recalculated.
- **Shop by school and class**: the user picks a school and class to see the recommended kit and booklist.
- Search with filters (category, school, class, price, availability mode). Start with Postgres full-text search, keeping the search code behind an interface.
- Admin: CRUD, bulk CSV import and export for products, SKUs, kits, and prices; image upload.

---

## 6. Inventory management

- `inventory_levels` per (SKU, location): `on_hand`, `reserved`, `available = on_hand - reserved`, `reorder_level`.
- `inventory_movements` ledger (append-only): receipt, sale, reservation, release, return, adjustment, transfer_out, transfer_in, kit_assemble, kit_disassemble, damage. Every change writes a movement row. Levels can be rebuilt from the ledger.
- **Reservations**: stock is reserved when a payment is initiated and expires after 15 minutes (configurable) if payment does not complete. A job releases expired reservations. Use `SELECT ... FOR UPDATE` or atomic conditional updates to prevent overselling under concurrency, and write a test that proves it.
- **Purchase / receiving**: record stock received at any location (supplier, invoice number).
- **Transfers**: central → store and store → store, with statuses (requested, approved, dispatched, received), discrepancy notes, and an in-transit quantity.
- **Stock counts**: cycle-count screens for store staff, with variance approval by the manager.
- Low-stock alerts and a reorder report per location.

---

## 7. Pricing, offers, and coupons

All price calculation lives in one pure, fully unit-tested module: `packages/pricing`. The cart, checkout, order creation, and invoices must all use it. Store a price snapshot on each order line.

### 7.1 Time-based offers (automatic)
- `offers`: name, scope (all, category, product, SKU, kit, school, class tag), discount type (percent | flat), value, max discount cap, `starts_at`, `ends_at` (IST), priority, active, and `stackable_with_coupons` (bool).
- Support a **schedule of tiers** as one campaign. Example "Early-bird session sale":
  - 1–31 Jan: 20% off
  - 1–28/29 Feb: 15% off
  - 1–31 Mar: 10% off
  - From 1 Apr: no discount
- If several offers match an item, apply the single best one for the customer unless an offer is marked combinable. Make this rule configurable and document it.
- Product pages show the strike-through MRP, the offer price, and a "20% off till 31 Jan" countdown label.
- Price is evaluated at order time. A cart opened in January and paid in February gets February's price. Show a "price updated" notice if it changed.

### 7.2 Coupons
- `coupons`: code (case-insensitive), type (percent | flat | free_shipping), value, max discount, minimum order value, scope (as for offers), validity window, total usage limit, per-user limit, first-order-only, allowed user segments or schools, and stackability with time-based offers.
- One coupon per order (configurable).
- Validate server-side with clear error messages ("Minimum order ₹500", "Expired", "Not applicable to items in cart").
- Track `coupon_redemptions`. Release a redemption if payment fails or the order is cancelled before dispatch.

### 7.3 Order of calculation
MRP → selling price → time-based offer → coupon → shipping fee → GST breakup (prices are GST-inclusive; compute taxable value and GST per line from its HSN rate) → round to paise. Document this order and test it with fixtures.

---

## 8. Cart, checkout, and order processing

### 8.1 Cart
- Each cart line carries a **fulfilment choice**: `pickup` (with a chosen store) or `delivery`. Options come from `resolveAvailability`. Pickup appears only for stores in the user's city that hold stock.
- If the user changes location, revalidate the whole cart and flag lines that are no longer serviceable.
- Guest carts merge into the user's cart at login.

### 8.2 Checkout
1. Address (for delivery lines), or confirmation of the pickup store and pickup window (for pickup lines).
2. **Ship together** toggle (delivery lines only):
   - **Off (default)**: lines ship from whichever location fulfils them best, possibly in several shipments that arrive at different times.
   - **On**: all delivery lines go in one consolidated shipment. The allocator first tries a single location that has everything. If none exists, it plans an internal transfer to a consolidation location, shows the longer ETA, and creates the shipment only after all items arrive there.
3. Price summary from `packages/pricing`, then coupon entry.
4. Payment through Razorpay. On success (verified by webhook, not just the client callback), create the order and confirm the reservations.

### 8.3 Order model
- `orders` (customer-facing) → `fulfilments`/`shipments` (one per location × mode, or one consolidated shipment) → `shipment_items`.
- Order status is derived from its shipments: `placed → confirmed → partially_shipped → shipped → partially_delivered → delivered`, plus `cancelled` and `returned`.
- Shipment state machine (enforce valid transitions in code and record every transition in `shipment_events` with actor and timestamp):
  - Pickup: `confirmed → packing → ready_for_pickup → picked_up (delivered)` | `expired` | `cancelled`
  - Own delivery: `confirmed → packing → out_for_delivery → delivered` | `delivery_failed → rescheduled` | `rejected_at_door`
  - Courier: `confirmed → packing → ready_to_ship → awb_assigned → picked_up_by_courier → in_transit → out_for_delivery → delivered` | `ndr` | `rto_initiated → rto_delivered`
- Allocation can be overridden by an admin before packing.
- Cancellation before packing returns the stock and triggers a refund. Returns and refunds use statuses: requested, approved, picked_up, received, refunded. Refund through the Razorpay refunds API.
- Generate a GST invoice PDF per shipment (seller = fulfilling location's GSTIN), plus packing slips and shipping labels.

---

## 9. Delivery and pickup verification

### 9.1 In-store pickup code
- After payment confirms, generate a **6-digit pickup code** per pickup shipment. Store only a hash plus the last 2 digits for display hints.
- Send the code to the customer by SMS, WhatsApp, and email, and show it in the app with a QR code.
- Notify the customer when the shipment reaches `ready_for_pickup`. The code works only in that state and only at that store.
- The store staff screen has a "Verify pickup" field where staff enter or scan the code. On a match, show the order items for a visual check, then "Confirm handover", which marks the shipment `delivered`, records the staff ID and time, and finalises the stock.
- Rate-limit attempts (for example, 5 tries, then a 15-minute lock per shipment) and log every attempt.
- Optional pickup expiry (for example, 7 days), with reminders, then auto-cancel and refund per policy.

### 9.2 OTP doorstep delivery (own store delivery)
- When the shipment moves to `out_for_delivery`, generate a delivery OTP (4–6 digits, hashed, expiring) and send it to the customer.
- The delivery agent screen (mobile-first) lists assigned drops with a map link and a call button. The agent enters the OTP from the customer. On a match, the shipment becomes `delivered`, with GPS location, timestamp, and an optional photo.
- Allow OTP resend with throttling. Admins can authorise a fallback ("customer unreachable") with a mandatory reason and photo, and it is audit-logged.

### 9.3 Open-box delivery (own store delivery)
- This is a per-shipment flag, chosen by the customer at checkout or set by default for certain categories (for example, kits and uniforms).
- Flow on the agent app: open the package in front of the customer and photograph the contents. The customer checks each item and marks it ✅ OK or ❌ reject (wrong, damaged, or missing, with a reason and photo). Then the agent verifies the OTP.
- Accepted items are delivered. Rejected items create a return automatically (item back to store stock as `returned` or `damaged`) and trigger a partial refund.
- A full rejection moves the shipment to `rejected_at_door`.

### 9.4 Third-party courier tracking
- Define a `ShippingProvider` interface: `checkServiceability`, `getRates`, `createShipment`, `generateLabel`, `schedulePickup`, `track`, `cancel`, `parseWebhook`. Implement **Shiprocket** first and **Delhivery** second. Add a `ManualProvider` (AWB number and tracking URL entered by staff).
- Receive webhooks at `/api/v1/webhooks/shipping/:provider` with signature/token verification and idempotency. A job polls `track` for active shipments every 2–4 hours as a fallback.
- Map each provider's statuses into our normalised shipment states. Keep the raw payloads in `shipment_tracking_events`.
- Customers see a tracking timeline in the web and app, plus push, SMS, and WhatsApp notifications on key transitions. Admins see an NDR/RTO queue to act on.

---

## 10. Apps and screens

### Web storefront (Next.js, SEO-friendly, server-rendered)
Home, location chip, category and listing pages with availability badges, search, product page (variant picker, offer label, fulfilment options), kit page (component list with optional deselect), shop by school and class, cart, checkout, payment, order success with pickup code and QR, my orders, tracking timeline, returns, addresses, profile and student profiles, and login (phone OTP).

### Mobile app (Expo)
Same customer flows as the web storefront, plus push notifications (Expo Notifications), deep links to orders, and native location permission. Role-gated sections:
- **Store mode**: order queue, packing, verify pickup code (keypad and QR scanner), stock lookup, and cycle count.
- **Delivery agent mode**: today's drops, navigate, OTP verify, open-box checklist with camera, and proof of delivery.

### Admin and store panel (web, `/admin` and `/store`)
Dashboard (sales, orders by status, low stock, pending pickups, NDRs), catalog and kits, CSV import, inventory by location, movements ledger, transfers, receiving, offers (with a campaign tier builder and calendar preview), coupons, orders and shipments (allocation override, AWB creation, label printing, cancellations, refunds), delivery agent assignment, users and roles, locations and service areas, notification templates, settings, and audit log.

### Reports
Sales by day, location, category, or school; offer and coupon performance; stock valuation; dead stock; and fulfilment SLA (time to pack, ship, and deliver). Every report exports to CSV.

---

## 11. Build phases (each ends with tests, seed data, and a manual QA checklist)

1. **Foundation**: monorepo, CI (lint, typecheck, test), env handling, Drizzle schema and migrations, RLS, auth with phone OTP and roles, seed data (1 central warehouse, 3 school stores in 2 cities, about 50 SKUs, 3 kits), and base layouts.
2. **Catalog and locations**: categories, products, variants, kits, admin CRUD, CSV import, pincode table, service areas, location detection, `resolveAvailability`, listing and product pages with badges.
3. **Inventory**: levels, ledger, receiving, adjustments, transfers, reservations with an expiry job, and concurrency tests.
4. **Pricing**: `packages/pricing`, time-based offer campaigns with tiers, coupons, GST breakup, and exhaustive unit tests (include the Jan 20% / Feb 15% / Mar 10% / none-from-April fixture, including the 31 Jan 23:59 IST → 1 Feb 00:00 IST boundary).
5. **Cart and checkout**: per-line fulfilment choice, ship-together allocation, Razorpay integration and webhooks, order creation, invoices.
6. **Fulfilment, own stores**: store panel, packing, pickup code flow, delivery agent flow with OTP and open-box, returns and refunds.
7. **Couriers**: provider interface, Shiprocket, then Delhivery, webhooks, polling job, tracking timeline, NDR/RTO queue.
8. **Mobile app**: Expo customer app, store mode, delivery agent mode, push notifications, EAS build profiles (dev, preview, production).
9. **Notifications and reports**: templated SMS, WhatsApp, email, and push; reports; audit log.
10. **Hardening and deployment**: rate limiting, security review (OWASP checklist, RLS tests per role), performance (indexes, caching of availability), backups, Vercel deploy, then the VPS deploy kit (section 12).

---

## 12. Deployment

### Stage 1: Vercel + Supabase (testing)
- `apps/web` on Vercel. Separate Supabase projects for staging and production.
- Vercel Cron calls `/api/v1/cron/*` (reservation expiry, tracking poll, offer cache refresh), protected by `CRON_SECRET`.
- `.env.example` lists every variable with comments.

### Stage 2: Hostinger VPS (KVM 2: Ubuntu 24.04, 2 vCPU, 8 GB RAM)
Deliver a `deploy/vps/` kit containing:
- `docker-compose.yml`: `web` (Next.js standalone), `worker` (pg-boss jobs and cron), and `caddy` (reverse proxy with automatic HTTPS). Set memory limits that fit 8 GB.
- **Database options**, documented with trade-offs:
  - (A) Keep Supabase Cloud for DB, Auth, and Storage, and move only the app to the VPS. This is the simplest option and the recommended first step.
  - (B) Self-host Supabase via its official docker-compose on the same VPS. It is feasible on 8 GB but tight, so trim unused services.
  - (C) Plain Postgres 16 plus an S3-compatible store, with auth moved behind the `packages/auth` interface.
- `setup.sh`: UFW firewall (22/80/443), fail2ban, a non-root deploy user, Docker install, swap file, unattended security upgrades.
- GitHub Actions workflow: build the image, push it to GHCR, then SSH-deploy with zero-downtime restart and a health check at `/api/health`.
- Nightly `pg_dump` backups with rotation, sent off-server (for example, to R2/S3), plus a documented restore drill.
- Log rotation, uptime monitoring, and a Sentry release step.
- Mobile apps point to `API_BASE_URL`, so switching from Vercel to the VPS is only an env change and a new OTA update.

---

## 13. Non-functional requirements

- **Security**: RLS on every table; server-side authorisation; hashed OTPs and pickup codes; rate limits on OTP, coupon, and code verification endpoints; webhook signature checks; no secrets in the client; audit log for every stock, price, and status change.
- **Correctness**: no overselling (concurrency test); idempotent payment and shipping webhooks; every state transition validated.
- **Performance**: product listing loads in under 2 s on 4G; availability resolution is cached per (pincode, SKU) for 60 s and invalidated on stock change; images go through Next/Image or a CDN.
- **Accessibility and i18n**: WCAG AA basics; all strings in i18n files (English first, with Hindi and regional languages ready to add).
- **Compliance (India)**: GST invoices, privacy policy and terms pages, consent for SMS and WhatsApp, and a data retention policy.
- **Code quality**: strict TypeScript, ESLint + Prettier, Conventional Commits, and a README per app and package.

---

## 14. Open decisions (record answers in docs/DECISIONS.md)

1. COD allowed? For which modes?
2. Should a pickup order become refundable or cancelled if not collected in N days?
3. Shipping fee rules: flat fee, weight-based, free above ₹X, and free for own-store delivery?
4. Can time-based offers and coupons stack, or is it best-of-both?
5. Return window per category (uniforms vs books vs kits)?
6. Should students and parents see school-specific products only after verifying enrolment?
7. Which SMS/WhatsApp provider and which maps provider?
