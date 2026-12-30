# PenPencil Store — Implementation Plan (Step 1, for approval)

Status: **Approved 2026-12-14.** Phase 1 built (see CLAUDE.md for current status).
Source of truth for requirements: `docs/SPEC.md`. Assumptions: `docs/DECISIONS.md`.

Contents

- A. Monorepo structure
- B. Database schema (enums, tables, indexes, constraints)
- C. RLS model and policies
- D. State machines (order, shipment, transfer, return, reservation, payment)
- E. Core algorithms (availability, allocation, pricing order, reservations)
- F. Phase-by-phase task list (maps to SPEC §11)

Versions checked against npm on 2026-12-14 (pinned at install time in Phase 1):
Next.js 16.5, Expo SDK 58, Drizzle ORM 0.45, Turborepo 2.11, pg-boss 12, Tailwind 4.3, Zod 4.6, Vitest 5.1, Node 22 LTS, pnpm 10.

---

## A. Monorepo structure

```
tgscommerce/
├─ apps/
│  ├─ web/                    Next.js (App Router, output: 'standalone')
│  │  ├─ app/(shop)/          storefront: home, c/[slug], p/[slug], kits/[slug], schools, cart, checkout, account/*
│  │  ├─ app/admin/           central + super admin panel
│  │  ├─ app/store/           store staff / manager panel
│  │  ├─ app/agent/           delivery-agent mobile-web fallback
│  │  ├─ app/api/v1/          REST for mobile: catalog, cart, checkout, orders, store, agent,
│  │  │                       webhooks/{razorpay,shipping/[provider]}, cron/*, openapi.json
│  │  ├─ app/api/health/      liveness + DB check
│  │  └─ server/              server-only glue (session, actions, route helpers)
│  ├─ mobile/                 Expo (Expo Router, NativeWind): (customer), (store), (agent)
│  └─ worker/                 Node process for the VPS: pg-boss workers + cron schedule
├─ packages/
│  ├─ config/                 tsconfig bases, eslint flat config, prettier
│  ├─ db/                     Drizzle schema, SQL migrations (incl. RLS), client, withUserContext(), seed
│  ├─ core/                   domain services (server-only): inventory, reservations, availability,
│  │                          allocation, orders, shipments (state machines), returns, kits, search
│  ├─ pricing/                PURE price engine (no I/O): offers, coupons, shipping fee, GST, rounding
│  ├─ validators/             Zod schemas shared by web/mobile/API (+ OpenAPI generation via zod-openapi)
│  ├─ api-client/             typed client generated from the OpenAPI spec
│  ├─ auth/                   AuthProvider interface + Supabase adapter (phone OTP, email/pw, Google)
│  ├─ storage/                StorageProvider interface + Supabase + S3 (R2/MinIO) adapters
│  ├─ payments/               PaymentProvider interface + Razorpay adapter (orders, verify, refunds, webhooks)
│  ├─ shipping/               ShippingProvider interface + Shiprocket, Delhivery, Manual adapters + status maps
│  ├─ notifications/          NotificationProvider (MSG91 SMS/WhatsApp, Resend/SMTP email, Expo push) + templates
│  ├─ geo/                    GeoProvider (reverse geocode; Nominatim/Google) + pincode lookup + IP-guess
│  ├─ jobs/                   pg-boss setup, job definitions, handlers (used by web cron routes and worker)
│  ├─ i18n/                   message catalogs (en first; hi ready)
│  ├─ ui-tokens/              design tokens → Tailwind preset + NativeWind preset
│  ├─ ui/                     shadcn/ui-based web components
│  └─ logger/                 pino + Sentry helpers
├─ deploy/vps/                docker-compose, Caddyfile, setup.sh, backup scripts (Phase 10)
├─ .github/workflows/         ci.yml (lint, typecheck, test, build); deploy-vps.yml (Phase 10)
├─ docs/                      SPEC.md, PLAN.md, DECISIONS.md, runbooks
├─ CLAUDE.md
└─ .env.example
```

Principles

- `packages/core` and `packages/db` are server-only (guarded with `import 'server-only'` style checks). The client never sees prices it can submit; it only sends ids + quantities + choices.
- Every external service sits behind an interface with an env-selected adapter, plus a `fake` adapter for tests and local dev (no keys needed to run the app locally).
- Portability: one `DATABASE_URL` (pooled) + `DATABASE_URL_DIRECT` (migrations). No Supabase-only features in business logic; Supabase is used for Auth + Storage via adapters only. Local dev and CI use plain Postgres 16 in Docker with a small `auth` shim (see C.1), so the same migrations run on Supabase and on a VPS Postgres.

---

## B. Database schema

Conventions: `uuid` PKs (`gen_random_uuid()`), `created_at/updated_at timestamptz` (UTC) on every table, money as `integer` paise (`bigint` for aggregates), quantities `integer`, soft-delete via `active`/`archived_at` where needed. Snake_case. All business "dates" are evaluated in `Asia/Kolkata`.

### B.1 Enums

| Enum                   | Values                                                                                                                                                                                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app_role`             | customer, store_staff, store_manager, delivery_agent, central_admin, super_admin                                                                                                                                                                           |
| `location_type`        | central_warehouse, school_store                                                                                                                                                                                                                            |
| `service_mode`         | pickup, own_delivery, courier                                                                                                                                                                                                                              |
| `product_type`         | standard, kit                                                                                                                                                                                                                                              |
| `product_status`       | draft, active, archived                                                                                                                                                                                                                                    |
| `kit_stock_mode`       | virtual, preassembled                                                                                                                                                                                                                                      |
| `kit_pricing_mode`     | fixed, components_minus_discount                                                                                                                                                                                                                           |
| `discount_type`        | percent, flat                                                                                                                                                                                                                                              |
| `coupon_type`          | percent, flat, free_shipping                                                                                                                                                                                                                               |
| `scope_type`           | all, category, product, sku, kit, school, grade                                                                                                                                                                                                            |
| `movement_type`        | receipt, sale, reservation, release, return, adjustment, transfer_out, transfer_in, kit_assemble, kit_disassemble, damage                                                                                                                                  |
| `reservation_status`   | active, committed, released, expired                                                                                                                                                                                                                       |
| `transfer_status`      | requested, approved, dispatched, received, cancelled                                                                                                                                                                                                       |
| `stock_count_status`   | draft, submitted, approved, rejected                                                                                                                                                                                                                       |
| `checkout_status`      | open, payment_pending, paid, expired, failed                                                                                                                                                                                                               |
| `order_status`         | placed, confirmed, partially_shipped, shipped, partially_delivered, delivered, cancelled, returned                                                                                                                                                         |
| `fulfilment_mode`      | pickup, own_delivery, courier                                                                                                                                                                                                                              |
| `shipment_status`      | awaiting_transfer, confirmed, packing, ready_for_pickup, ready_to_ship, awb_assigned, picked_up_by_courier, in_transit, out_for_delivery, delivered, delivery_failed, rescheduled, rejected_at_door, ndr, rto_initiated, rto_delivered, expired, cancelled |
| `payment_status`       | created, authorized, captured, failed, refunded, partially_refunded                                                                                                                                                                                        |
| `refund_status`        | pending, processing, processed, failed                                                                                                                                                                                                                     |
| `return_status`        | requested, approved, rejected, picked_up, received, refunded                                                                                                                                                                                               |
| `return_source`        | customer, open_box, cancellation, pickup_expiry                                                                                                                                                                                                            |
| `code_kind`            | pickup_code, delivery_otp                                                                                                                                                                                                                                  |
| `notification_channel` | sms, whatsapp, email, push                                                                                                                                                                                                                                 |
| `notification_status`  | queued, sent, failed, skipped                                                                                                                                                                                                                              |
| `shipping_provider`    | shiprocket, delhivery, manual                                                                                                                                                                                                                              |
| `actor_type`           | user, system, provider_webhook, job                                                                                                                                                                                                                        |

### B.2 Identity and people

**profiles** — 1:1 with auth user
`id uuid PK` (= auth user id), `phone text unique`, `email citext unique null`, `full_name`, `locale text default 'en'`, `default_address_id uuid null`, `marketing_sms_consent bool`, `whatsapp_consent bool`, `consent_updated_at`, `is_blocked bool`.

**user_roles** — role grants; store-scoped roles carry a location
`id PK`, `user_id → profiles`, `role app_role`, `location_id → locations null` (required for store_staff/store_manager/delivery_agent; CHECK), `granted_by`, `created_at`.
Unique `(user_id, role, coalesce(location_id, nil-uuid))`. Index `(user_id)`, `(location_id, role)`.
Every user implicitly has `customer`; staff may also shop.

**student_profiles**
`id`, `user_id → profiles`, `name`, `school_id → schools null`, `grade smallint null` (−2..12: −2 Nursery, −1 LKG, 0 UKG, 1..12), `board text null`. Index `(user_id)`.

**addresses**
`id`, `user_id`, `label`, `name`, `phone`, `line1`, `line2`, `landmark`, `city`, `state`, `pincode char(6) → pincodes`, `lat`, `lng`, `is_default bool`. Partial unique index `(user_id) where is_default`.

**push_tokens** `id`, `user_id`, `token unique`, `platform`, `last_seen_at`.

**auth_handoffs** (Phase 8, D-085) `id`, `code_hash unique`, `session_id → auth_sessions`, `next_path`, `expires_at`, `used_at`. One-time mobile → web sign-in codes; server-only.

### B.3 Locations and serviceability

**pincodes** (reference, seeded from public India Post dataset)
`pincode char(6) PK`, `office_name`, `city`, `district`, `state`, `lat`, `lng`. Index `(city)`, `(district)`.

**locations**
`id`, `type location_type`, `code text unique` (e.g. `BLR-GK1`), `name`, `address_line`, `city`, `state`, `pincode → pincodes`, `lat`, `lng`, `gstin`, `legal_name`, `active`, `pickup_enabled`, `pickup_hours jsonb` (`{mon:[["09:00","17:00"]],…}`), `local_delivery_enabled`, `local_delivery_radius_km numeric null`, `pack_sla_hours int`, `courier_pickup_address_id text null` (provider-side id).
Index `(type, active)`, `(city)`.

**location_service_areas**
`id`, `location_id`, `mode service_mode`, `pincode char(6) null`, `city text null`, `state text null`, `all_india bool default false`, `eta_min_days`, `eta_max_days`, `active`.
CHECK exactly one of pincode/city/state/all_india. Indexes `(pincode, mode)`, `(city, mode)`, `(location_id)`.
Own-delivery coverage = explicit pincode rows, or (if `local_delivery_radius_km` set) pincodes within radius — materialised into pincode rows by an admin action so lookups stay index-only.

**schools**
`id`, `name`, `slug unique`, `location_id → locations null` (the school's store), `city`, `board`, `active`. A school may have no store.

### B.4 Catalog

**categories** `id`, `parent_id → categories null`, `name`, `slug unique`, `path ltree` (or materialised `path text`), `sort`, `active`. Index on path.

**products**
`id`, `type product_type`, `status product_status`, `name`, `slug unique`, `description`, `category_id`, `brand`, `board text null`, `subject text null`, `language text null`, `hsn_code`, `gst_rate_bp int` (basis points: 500 = 5%), `open_box_default bool`, `attributes jsonb`, `search_vector tsvector GENERATED` (name A, brand/subject B, description C). GIN index on `search_vector`; index `(category_id, status)`; trigram index on name (pg_trgm) for typo tolerance.

**product_schools** `(product_id, school_id)` PK. **product_grades** `(product_id, grade)` PK.

**skus** (variants)
`id`, `product_id`, `sku_code unique`, `title` (e.g. "Size 32 / White"), `options jsonb` (`{"size":"32","colour":"white"}`), `mrp_paise int`, `price_paise int` (selling price, GST-inclusive), CHECK `price_paise <= mrp_paise`, `hsn_code null` / `gst_rate_bp null` (override product), `weight_g`, `length_mm`, `width_mm`, `height_mm`, `barcode null`, `active`.
Index `(product_id)`, `(barcode)`.

**product_images** `id`, `product_id`, `sku_id null`, `storage_key`, `alt`, `sort`.

**kits** — 1:1 with the kit's SKU (a kit is a product of `type = kit` with exactly one SKU)
`sku_id PK → skus`, `stock_mode kit_stock_mode`, `pricing_mode kit_pricing_mode`, `kit_discount_type discount_type null`, `kit_discount_value int null`, `school_id null`, `grade smallint null`, `academic_year text null`.
When `pricing_mode = fixed`, the kit SKU's `price_paise` is the price; otherwise price = Σ(selected component price × qty) − kit discount (computed by `pricing`).

**kit_components** `id`, `kit_sku_id`, `component_sku_id`, `quantity int > 0`, `optional bool`, `sort`. Unique `(kit_sku_id, component_sku_id)`. CHECK component is not itself a kit (enforced in service + trigger).

### B.5 Inventory

**inventory_levels**
`sku_id`, `location_id`, PK `(sku_id, location_id)`, `on_hand int`, `reserved int`, `in_transit_in int`, `reorder_level int`, `updated_at`, `version bigint`.
CHECK `on_hand >= 0`, `reserved >= 0`, `reserved <= on_hand`. `available` is a generated column `on_hand - reserved`. Index `(location_id) where on_hand - reserved <= reorder_level` for low stock.
Only virtual kits have no rows here; pre-assembled kits have rows on the kit SKU.

**inventory_movements** — append-only ledger (UPDATE/DELETE revoked; trigger raises)
`id bigint identity PK`, `sku_id`, `location_id`, `type movement_type`, `qty_on_hand_delta int`, `qty_reserved_delta int`, `ref_type text` (order, checkout, transfer, receipt, count, kit_assembly, return, adjustment), `ref_id uuid`, `reason text null`, `actor_type`, `actor_id null`, `created_at`.
Index `(sku_id, location_id, id)`, `(ref_type, ref_id)`, `(created_at)`.
Invariant (tested): for every (sku, location), Σ deltas = levels. `rebuild_inventory_levels()` SQL function recomputes from ledger.

**stock_reservations**
`id`, `checkout_session_id`, `sku_id`, `location_id`, `quantity`, `status reservation_status`, `expires_at`, `order_item_id null`, `created_at`. Index `(status, expires_at)`, `(checkout_session_id)`.

**purchase_receipts** `id`, `location_id`, `supplier_name`, `invoice_no`, `invoice_date`, `received_by`, `notes`. **purchase_receipt_items** `id`, `receipt_id`, `sku_id`, `quantity`, `unit_cost_paise` (feeds stock valuation; weighted-average cost kept on `sku_location_costs(sku_id, location_id, avg_cost_paise)`).

**stock_transfers** `id`, `transfer_no unique`, `from_location_id`, `to_location_id`, `status transfer_status`, `reason` (replenishment | consolidation), `order_id null` (for ship-together), `requested_by`, `approved_by`, `dispatched_at`, `received_at`, `notes`.
**stock_transfer_items** `id`, `transfer_id`, `sku_id`, `qty_requested`, `qty_dispatched`, `qty_received`, `discrepancy_note`.

**stock_counts** `id`, `location_id`, `status stock_count_status`, `counted_by`, `approved_by`, `submitted_at`, `approved_at`, `scope_note`.
**stock_count_items** `id`, `count_id`, `sku_id`, `system_qty` (snapshot), `counted_qty`, `variance` (generated).

**kit_assemblies** `id`, `kit_sku_id`, `location_id`, `quantity` (negative = disassemble), `actor_id`, `created_at`.

### B.6 Pricing: offers and coupons

**offer_campaigns** `id`, `name`, `description`, `priority int`, `stackable_with_coupons bool`, `combinable bool` (may combine with other combinable offers), `active`, `created_by`.
**offer_tiers** `id`, `campaign_id`, `starts_at timestamptz`, `ends_at timestamptz null` (exclusive), `discount_type`, `value int` (bp for percent, paise for flat), `max_discount_paise null`, `label text` (e.g. "20% off till 31 Jan"). Exclusion constraint: tiers in one campaign don't overlap (`tstzrange` + gist). Admin enters IST dates; stored as UTC instants of IST midnight.
**offer_scopes** `id`, `campaign_id`, `scope scope_type`, `ref_id uuid null`, `grade smallint null`. Index `(scope, ref_id)`.

**coupons** `id`, `code citext unique`, `type coupon_type`, `value int`, `max_discount_paise null`, `min_order_paise int default 0`, `starts_at`, `ends_at`, `usage_limit int null`, `per_user_limit int null`, `first_order_only bool`, `stackable_with_offers bool`, `allowed_school_ids uuid[] null`, `allowed_segments text[] null`, `active`.
**coupon_scopes** same shape as offer_scopes.
**coupon_redemptions** `id`, `coupon_id`, `user_id`, `checkout_session_id`, `order_id null`, `discount_paise`, `status` (reserved | confirmed | released), `created_at`. Index `(coupon_id, status)`, `(coupon_id, user_id, status)`. Usage counts only `reserved|confirmed`; the count + insert happen in one transaction under `SELECT … FOR UPDATE` on the coupon row.

**shipping_fee_rules** `id`, `mode service_mode`, `min_order_paise null`, `weight_from_g`, `weight_to_g`, `fee_paise`, `free_above_paise null`, `active`, `priority`.

**hero_slides** `id`, `title`, `subtitle`, `badge`, `cta_label`, `link` (site path), `image_key`, `theme`, `offer_campaign_id null`, `product_id null`, `sort`, `active`, `starts_at null`, `ends_at null`, `created_by`. **sponsored_products** `id`, `product_id`, `sponsor`, `sort`, `active`, `starts_at`, `ends_at`. **marketing_popups** `id`, `name`, `title`, `body`, `image_key`, `cta_label`, `link`, `coupon_code`, `product_id null`, `theme`, `trigger` (load/delay/scroll/exit), `delay_seconds`, `frequency` (once/daily/session/always), `audience` (all/guests/customers), `pages` (home/shop/all), `priority`, `active`, window (D-108). **product_relations** `product_id`, `related_product_id`, `kind` (cross_sell/related), `sort`; PK (product_id, kind, related_product_id) (D-109). **catalog_terms** `id`, `kind` (board/stream/subject/medium/publisher/section), `name`, `slug` (unique per kind), `sort`, `active`; **product_terms** `product_id`, `term_id`; PK (product_id, term_id); `products` gain `author`, `isbn`, `edition`; `kits.stock_mode` gains `packed` and `kits.contents text[]` (D-123, D-124). **booklists** `id`, `school_id`, `grade`, `academic_year`, `title`, `status` (draft/published/closed), `preorder_open`, `early_bird_bp`, `early_bird_until`, `offer_campaign_id`, `notes`; **booklist_items** `booklist_id`, `sku_id`, `quantity`, `optional`, `sort`, `note`; **preorders** `id`, `user_id`, `booklist_id`, `student_id`, `status` (open/notified/converted/cancelled), `notified_at`; **preorder_items** `preorder_id`, `sku_id`, `quantity` (D-128). **loyalty_ledger** `user_id`, `points` (±), `kind` (earn/redeem/reverse/referral/adjust), `order_id`, `coupon_id`, `note`; **referrals** `referrer_id`, `referee_id` (unique), `code`, `rewarded_at` (D-131). **payment_links** `order_id`, `shipment_id`, `token_hash` (unique), `token_cipher`, `amount_paise`, `status` (open/paid/cancelled), `provider`, `provider_order_id` (unique), `payment_id`, `expires_at`, `paid_at`, `created_by` (D-156). **store_credits** `kind` (gift_card/credit_note), `code_hash` (unique), `code_cipher`, `last4`, `user_id null`, `school_id null`, `initial_paise`, `balance_paise`, `status` (active/void), `expires_at`, `note`, `issued_by`; **store_credit_moves** (append-only) `credit_id`, `kind` (issue/hold/release/refund/void), `amount_paise` (±), `checkout_session_id`, `order_id`, `refund_id`; `checkout_sessions.credit_id/credit_paise`; refund method `credit` (D-158). **till_closes** `location_id`, `business_date` (unique per store and day), `expected_cash_paise`, `expected_cod_paise`, `expected_upi_paise`, `counted_cash_paise`, `counted_upi_paise`, `cash_diff_paise`, `upi_diff_paise`, `status` (balanced/short/over), `note`, `closed_by`, `closed_at`, `reviewed_by`, `reviewed_at`, `review_note` (D-162). **payment_checks** `check_date` (IST day), `status` (running/ok/issues/failed), `provider`, `provider_checked`, `summary`, `issues` (jsonb list), `issue_count`, `error`, `triggered_by`, `finished_at` (D-161). **brands** `name` (unique, any case), `slug`, `description`, `logo_key`, `website`, `manufacturer_name`, `manufacturer_address`, `country_of_origin`, `active`; **brand_suppliers** `brand_id` (PK), `supplier_name`, `contact_name`, `phone`, `email`, `gstin`, `address`, `lead_time_days`, `notes`; `products.brand_id` (D-177). **search_synonyms** `term` (unique), `synonyms text[]`, `created_by`; **search_queries** `query` (normalised words), `day` (IST), `searches`, `zero_results`, `last_results`; PK (query, day) (D-176). **purchase_orders** `po_no`, `location_id`, `brand_id`, `supplier_name/email/phone/gstin` (copied), `status` (draft/sent/partly_received/received/cancelled), `expected_on`, `sent_at`, `first_received_at`, `closed_at`; **purchase_order_items** `po_id`, `sku_id`, `quantity`, `received_qty`, `unit_cost_paise`; `purchase_receipts.po_id` (D-178). **stock_write_offs** `location_id`, `sku_id`, `quantity`, `reason` (damaged/lost/expired/old_edition/other), `note`, `status` (pending/approved/rejected), `unit_cost_paise`, `requested_by`, `decided_by`, `decided_at`, `decision_note` (D-179). **institution_accounts** `user_id` (PK), `name`, `gstin`, `billing_address`, `credit_limit_paise`, `credit_days`; **bulk_quotes** `quote_no`, `user_id`, `institution_name`, `gstin`, `contact_name`, `phone`, `email`, `location_id`, `needed_by`, `message`, `status` (requested/quoted/accepted/declined/expired/cancelled), `valid_until`, `admin_note`, `on_account`, `order_id`, `due_on`, `paid_paise`; **bulk_quote_items** `quote_id`, `sku_id`, `quantity`, `unit_price_paise`; payment mode `on_account` (D-180). **wishlist_items** `user_id`, `student_profile_id null`, `product_id`, `nudged_campaign_id`, `nudged_at`; **wishlist_shares** `user_id`, `student_profile_id null`, `code` (unique), `opens` (D-181). **product_reviews** `product_id`, `user_id` (unique pair), `order_item_id`, `rating` 1–5, `title`, `body`, `author_name`, `status` (pending/approved/rejected), `moderated_by`, `moderated_at`, `reject_reason`; `products.rating_count/rating_sum` (D-182). **campaigns** `name`, `title`, `message`, `path`, `channels text[]`, `segment` (school/class/city/ordered or not since/children), `status` (draft/scheduled/sending/sent/cancelled), `scheduled_at`, `sent_at`, `recipients`, `created_by`; **campaign_recipients** `campaign_id`, `user_id`; PK both (D-189). **birthday_treats** `student_profile_id`, `user_id`, `year`, `coupon_id`; unique (student_profile_id, year); `student_profiles.birth_date` (D-190). **funnel_events** `day` (IST), `session_id` (random, not a user), `step` (visit/product/cart/checkout/paid), `device` (phone/tablet/desktop/app), `school_id null`; PK (day, session_id, step) (D-192). **approval_requests** `kind` (offer/write_off/refund), `entity_id`, `summary`, `amount_paise`, `payload`, `status` (pending/approved/rejected/cancelled/failed), `requested_by`, `decided_by`, `decided_at`, `note`, `result_id`; one pending per (kind, entity_id); `refunds.held_for_approval` (D-193). **refill_reminders** `title`, `message`, `path`, `category_id`, `school_id`, `grade`, `send_at`, `status`, `sent_count` (D-133). New columns: `locations.pickup_slot_minutes/pickup_slot_capacity/daily_pack_target`, `shipments.pickup_slot_at` (D-129); `products.private_label/checkout_addon/personalised`, `cart_items/order_items.personalisation` (D-130); `profiles.referral_code`, `coupons.owner_user_id` (D-131); `schools.partner_share_bp`, `user_roles.school_id`, role `school_partner` (D-132); `student_profiles.section` (D-135); payment mode `pay_at_store` (D-134). **delivery_positions** `shipment_id` (PK), `agent_id`, `lat`, `lng`, `accuracy_m`, `recorded_at`, `updated_at`; latest position only, deleted when the drop leaves out_for_delivery (D-205).

**settings** `key text PK`, `value jsonb`, `updated_by`, `updated_at` — feature flags (COD, coupons_per_order, reservation_ttl_minutes, pickup_expiry_days, offer_resolution = best_single|combine, otp settings…).

### B.7 Cart

**carts** `id`, `status` (active | converted | merged), `user_id null`, `guest_token text unique null`, `pincode char(6)`, `city`, `ship_together bool`, `coupon_code citext null`, `updated_at`. Unique partial index `(user_id) where status = active`.
**cart_items** `id`, `cart_id`, `sku_id`, `quantity`, `fulfilment_mode` (`pickup` | `delivery`), `pickup_location_id null`, `deselected_component_ids uuid[] default '{}'`, `open_box bool null`, `last_seen_price_paise` (only used to show "price updated"), `unserviceable bool` (flag after location change). Unique `(cart_id, sku_id, fulfilment_mode, pickup_location_id, deselected_component_ids)`.

### B.8 Checkout, orders, payments

**checkout_sessions** — the server-side "intent"; order is created only after verified payment
`id`, `cart_id`, `user_id`, `status checkout_status`, `pricing_snapshot jsonb` (full output of `pricing` incl. per-line breakup), `allocation_plan jsonb` (output of allocator), `address_snapshot jsonb`, `total_paise`, `razorpay_order_id unique null`, `payment_method_hint`, `expires_at`, `idempotency_key unique`, `created_at`.

**orders**
`id`, `order_no text unique` (`GK-YYMMDD-XXXXX`), `user_id`, `checkout_session_id unique`, `status order_status`, `pincode`, `ship_together bool`, `address_snapshot jsonb`, `subtotal_mrp_paise`, `subtotal_paise`, `offer_discount_paise`, `coupon_discount_paise`, `shipping_paise`, `tax_paise`, `total_paise`, `coupon_id null`, `payment_mode` (prepaid|cod), `placed_at`, `cancelled_at`, `cancel_reason`.
Index `(user_id, placed_at desc)`, `(status, placed_at)`.

**order_items**
`id`, `order_id`, `sku_id`, `product_name`, `sku_title` (snapshots), `is_kit bool`, `kit_components_snapshot jsonb null` (selected components, qty, unit prices), `quantity`, `mrp_paise`, `unit_price_paise`, `offer_id null`, `offer_discount_paise`, `coupon_discount_paise`, `shipping_alloc_paise`, `line_total_paise`, `taxable_paise`, `gst_rate_bp`, `cgst_paise`, `sgst_paise`, `igst_paise`, `hsn_code`, `fulfilment_mode`, `price_snapshot jsonb`.

**shipments**
`id`, `shipment_no unique`, `order_id`, `location_id` (fulfilling/seller location), `mode fulfilment_mode`, `status shipment_status`, `consolidation_transfer_id null`, `open_box bool`, `eta_min_date`, `eta_max_date`, `agent_id null` (delivery_agent), `pickup_window jsonb null`, `pickup_expires_at null`, `provider shipping_provider null`, `provider_shipment_id`, `awb`, `tracking_url`, `label_key`, `invoice_id null`, `packed_at`, `shipped_at`, `delivered_at`, `delivered_by null`, `last_tracking_sync_at`, `version bigint`.
Index `(location_id, status)`, `(order_id)`, `(agent_id, status)`, `(provider, awb)`, `(status) where status in (in_transit, out_for_delivery, ndr, rto_initiated, picked_up_by_courier)` for polling.

**shipment_items** `id`, `shipment_id`, `order_item_id`, `quantity`, `component_sku_id null` (for kits: per-component lines for picking), `open_box_result` (pending|ok|rejected), `reject_reason`, `reject_photo_key`.

**shipment_events** — every transition `id bigint`, `shipment_id`, `from_status`, `to_status`, `actor_type`, `actor_id`, `reason`, `meta jsonb`, `created_at`. Append-only.

**shipment_tracking_events** `id`, `shipment_id`, `provider`, `provider_status`, `mapped_status`, `location_text`, `event_at`, `raw jsonb`, `dedupe_key unique`.

**verification_codes** `id`, `shipment_id`, `kind code_kind`, `code_hash text` (HMAC-SHA256 with server pepper; 6 digits is brute-forceable offline so hashing is keyed), `hint text` (last 2 digits), `code_cipher text null` (AES-GCM copy for the customer, D-058), `expires_at`, `attempts int`, `locked_until`, `consumed_at`, `consumed_by`, `send_count`, `last_sent_at`. Partial unique `(shipment_id, kind) where consumed_at is null`.
**verification_attempts** `id`, `verification_code_id`, `actor_id`, `success bool`, `ip`, `created_at`.

**delivery_proofs** `id`, `shipment_id`, `agent_id`, `lat`, `lng`, `photo_keys text[]`, `otp_verified bool`, `fallback_reason null`, `fallback_authorized_by null`, `created_at`.

**payments** `id`, `checkout_session_id`, `order_id null`, `provider` ('razorpay'), `provider_order_id`, `provider_payment_id unique null`, `status payment_status`, `amount_paise`, `method`, `captured_at`, `raw jsonb`.
**refunds** `id`, `payment_id`, `order_id`, `return_id null`, `amount_paise`, `status refund_status`, `provider_refund_id unique null`, `reason`, `idempotency_key unique`, `created_by`.
**returns** `id`, `return_no`, `order_id`, `shipment_id`, `source return_source`, `status return_status`, `reason`, `requested_by`, `approved_by`, `refund_id null`.
**return_items** `id`, `return_id`, `order_item_id`, `quantity`, `condition` (resellable | damaged), `photo_keys text[]`.

**invoices** `id`, `invoice_no unique` (per seller GSTIN per Indian FY: `BLRGK1/26-27/000123`), `shipment_id unique`, `seller_location_id`, `seller_gstin`, `buyer_snapshot jsonb`, `place_of_supply_state`, `totals jsonb`, `pdf_key`, `issued_at`.
**invoice_sequences** `(location_id, fy) PK`, `last_no` — incremented with `UPDATE … RETURNING` in the order transaction.

### B.9 Integration, notifications, audit

**webhook_events** `id`, `source` (razorpay | shiprocket | delhivery), `event_id`, `signature_valid bool`, `payload jsonb`, `received_at`, `processed_at`, `error`. Unique `(source, event_id)` → idempotency.
**notification_templates** `id`, `key` (e.g. `pickup.ready`), `channel`, `locale`, `subject`, `body` (mustache), `provider_template_id` (DLT/WhatsApp template id), `active`. Unique `(key, channel, locale)`.
**notifications** (outbox) `id`, `user_id`, `channel`, `template_key`, `payload jsonb`, `to_address`, `status`, `provider_message_id`, `error`, `sent_at`. Sent by a job.
**audit_logs** `id bigint`, `actor_id`, `actor_type`, `action` (e.g. `price.update`), `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `ip`, `user_agent`, `created_at`. Append-only. Written by the service layer for every stock, price, and status change.
**rate_limits** `key text PK`, `window_start timestamptz`, `count int` — DB-backed so it works on Vercel and VPS without Redis.
pg-boss creates its own `pgboss` schema.

---

## C. RLS model and policies

### C.1 How RLS applies when the server uses Drizzle

- Two DB roles used by the app: `app_user` path and `service` path.
  - **User path** (default): `withUserContext(user, fn)` opens a transaction and runs `set local role authenticated; select set_config('request.jwt.claims', '{"sub": "...", ...}', true)`. All storefront/staff reads and writes go through this, so RLS is defence-in-depth behind the server-side checks.
  - **Service path**: webhooks, jobs, and the internals of privileged domain operations (e.g. committing stock) run as the owner role with `bypassrls`, always after an explicit server-side authorisation check, and always writing audit rows.
- `auth.uid()` exists on Supabase. For plain Postgres (CI/VPS option C), migration `0000_auth_shim.sql` creates schema `auth`, `auth.uid()` reading `request.jwt.claims`, and roles `anon`, `authenticated`, `service_role` **only if missing**. Same policies run unchanged on both.
- Helper functions (`SECURITY DEFINER`, `STABLE`, `search_path` pinned), in schema `app`:
  - `app.uid()` → `auth.uid()`
  - `app.has_role(r app_role)` → bool
  - `app.is_admin()` → central_admin or super_admin
  - `app.staff_locations()` → `uuid[]` of locations where the user is store_staff/store_manager
  - `app.manager_locations()`, `app.agent_locations()`

### C.2 Policies (every table has RLS enabled; default deny)

| Table group                                                                                                                                               | customer                                                                    | store_staff / manager                                                           | delivery_agent                                                        | central_admin                   | super_admin |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------- | ----------- |
| pincodes, categories, active products/skus/kits/images, schools, active locations, service areas, active offer campaigns/tiers/scopes, shipping fee rules | read (anon too)                                                             | read                                                                            | read                                                                  | all                             | all         |
| profiles, addresses, student_profiles, push_tokens, carts, cart_items                                                                                     | own rows (`user_id = uid`)                                                  | own                                                                             | own                                                                   | read all                        | all         |
| user_roles                                                                                                                                                | read own                                                                    | read own                                                                        | read own                                                              | read all; write non-admin roles | all         |
| inventory_levels                                                                                                                                          | none (availability via server function)                                     | read/write where `location_id = any(staff_locations)`; adjustments manager only | read own locations                                                    | all                             | all         |
| inventory_movements                                                                                                                                       | none                                                                        | read own locations; insert via service only                                     | none                                                                  | read all                        | read all    |
| stock_transfers(+items)                                                                                                                                   | none                                                                        | read where from/to in staff_locations; insert request (manager)                 | none                                                                  | all                             | all         |
| stock_counts(+items)                                                                                                                                      | none                                                                        | own locations; approve = manager                                                | none                                                                  | all                             | all         |
| purchase_receipts(+items)                                                                                                                                 | none                                                                        | own locations                                                                   | none                                                                  | all                             | all         |
| orders, order_items, payments, refunds, returns                                                                                                           | own (`user_id = uid`)                                                       | orders having a shipment at their location (read)                               | orders of shipments assigned to them (read, limited columns via view) | all                             | all         |
| shipments, shipment_items, shipment_events                                                                                                                | own order's                                                                 | `location_id in staff_locations` (read/update via service)                      | `agent_id = uid`                                                      | all                             | all         |
| verification_codes, verification_attempts                                                                                                                 | read own pickup codes (`own_read`; plain code decrypted server-side, D-058) | none direct (verify via service RPC)                                            | none direct                                                           | read                            | read        |
| delivery_proofs                                                                                                                                           | own order's (read)                                                          | own locations                                                                   | own (insert)                                                          | all                             | all         |
| coupons, coupon_scopes (offers and fee rules are public, see above)                                                                                       | none (resolved server-side)                                                 | none                                                                            | none                                                                  | all                             | all         |
| coupon_redemptions                                                                                                                                        | own (read)                                                                  | none                                                                            | none                                                                  | all                             | all         |
| invoices                                                                                                                                                  | own order's                                                                 | own locations                                                                   | none                                                                  | all                             | all         |
| notifications, notification_templates                                                                                                                     | own notifications (read)                                                    | none                                                                            | none                                                                  | all                             | all         |
| hero_slides, sponsored_products, marketing_popups (active rows; time window checked in the app, D-108)                                                    | read (anon too)                                                             | read                                                                            | read                                                                  | all                             | all         |
| brands (D-177)                                                                                                                                            | read (anon too)                                                             | read                                                                            | read                                                                  | all                             | all         |
| product_relations (D-109)                                                                                                                                 | read (anon too)                                                             | read                                                                            | read                                                                  | all                             | all         |
| catalog_terms (D-123)                                                                                                                                     | read active (anon too)                                                      | read                                                                            | read                                                                  | all                             | all         |
| product_terms (D-123)                                                                                                                                     | read (anon too)                                                             | read                                                                            | read                                                                  | all                             | all         |
| booklists, booklist_items (published lists only, D-128)                                                                                                   | read (anon too)                                                             | read                                                                            | read                                                                  | all                             | all         |
| preorders, preorder_items (D-128)                                                                                                                         | own (read; writes through the server)                                       | none                                                                            | none                                                                  | all                             | all         |
| loyalty_ledger, referrals (D-131)                                                                                                                         | own (read)                                                                  | none                                                                            | none                                                                  | all                             | all         |
| refill_reminders (D-133)                                                                                                                                  | none                                                                        | none                                                                            | none                                                                  | all                             | all         |
| payment_links (D-156)                                                                                                                                     | none                                                                        | none                                                                            | none                                                                  | all                             | all         |
| store_credits (D-158)                                                                                                                                     | own (read)                                                                  | none                                                                            | none                                                                  | all                             | all         |
| store_credit_moves (D-158), append-only                                                                                                                   | none                                                                        | none                                                                            | none                                                                  | read + insert                   | all         |
| payment_checks (D-161)                                                                                                                                    | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| brand_suppliers (D-177)                                                                                                                                   | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| search_queries (D-176)                                                                                                                                    | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| purchase_orders, purchase_order_items, stock_write_offs (D-178, D-179)                                                                                    | none                                                                        | read (own store; writes through the server)                                     | none                                                                  | read                            | all         |
| institution_accounts, bulk_quotes, bulk_quote_items (D-180)                                                                                               | own (read; writes through the server)                                       | none                                                                            | none                                                                  | read                            | all         |
| wishlist_items, wishlist_shares (D-181)                                                                                                                   | own (read; writes through the server)                                       | none                                                                            | none                                                                  | none                            | all         |
| product_reviews (D-182)                                                                                                                                   | read approved (anon too) + own                                              | read approved                                                                   | read approved                                                         | read                            | all         |
| search_synonyms (D-176)                                                                                                                                   | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| till_closes (D-162)                                                                                                                                       | none                                                                        | read (own store)                                                                | none                                                                  | read                            | all         |
| queue_tokens (D-164)                                                                                                                                      | read own                                                                    | read (own store)                                                                | none                                                                  | read                            | all         |
| size_exchanges (D-167)                                                                                                                                    | read own                                                                    | read (own store)                                                                | none                                                                  | read                            | all         |
| stock_alerts (D-168)                                                                                                                                      | read own                                                                    | none                                                                            | none                                                                  | none                            | all         |
| prize_draws (D-187)                                                                                                                                       | read own                                                                    | none                                                                            | none                                                                  | none                            | all         |
| birthday_treats (D-190)                                                                                                                                   | read own                                                                    | none                                                                            | none                                                                  | none                            | all         |
| campaigns (D-189)                                                                                                                                         | none                                                                        | none                                                                            | none                                                                  | read, write (admin)             | all         |
| campaign_recipients (D-189)                                                                                                                               | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| approval_requests (D-193)                                                                                                                                 | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| funnel_events (D-192)                                                                                                                                     | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| delivery_positions (D-205)                                                                                                                                | none                                                                        | none                                                                            | none                                                                  | read                            | all         |
| preorder_packs (D-170)                                                                                                                                    | none                                                                        | read (own store)                                                                | none                                                                  | none                            | all         |
| help_requests (D-174)                                                                                                                                     | read own                                                                    | read (own store)                                                                | none                                                                  | read                            | all         |
| help_messages (D-174)                                                                                                                                     | read (on requests they can read)                                            | read (own store)                                                                | none                                                                  | read                            | all         |
| audit_logs, webhook_events, rate_limits, settings, auth_handoffs                                                                                          | none                                                                        | none                                                                            | none                                                                  | read                            | all         |

Store users never see other stores' data; tested per role in Phase 10 (and a smoke subset from Phase 1).

---

## D. State machines

Implemented in `packages/core/src/state/` as typed transition tables. A single `transition(shipment, to, actor, meta)` function validates `from → to` against the table, checks the actor's permission for that edge, runs side-effects in the same DB transaction (stock, codes, notifications outbox), uses optimistic locking on `version`, and writes `shipment_events`. Illegal transitions throw `InvalidTransitionError`.

### D.1 Shipment — pickup

```
awaiting_transfer ─(transfer received)→ confirmed
confirmed ─(staff)→ packing ─(staff)→ ready_for_pickup ─(verify code + confirm handover)→ delivered
confirmed|packing|ready_for_pickup ─(admin/customer before packing; system)→ cancelled
ready_for_pickup ─(job: pickup_expires_at passed)→ expired      [refund per policy]
```

`picked_up` in the spec == `delivered` here (one terminal "done" state for order derivation; event meta records `handover=pickup`).
Side-effects: `confirmed` generates the pickup code (hash + hint) and sends it; `ready_for_pickup` notifies; `delivered` commits stock (on_hand −, reserved −) and records staff id; `cancelled`/`expired` release stock + refund.

### D.2 Shipment — own delivery

```
awaiting_transfer → confirmed → packing → out_for_delivery ─(OTP ok [+ open-box all ok])→ delivered
out_for_delivery ─(open-box: some rejected, OTP ok)→ delivered   [auto return for rejected items + partial refund]
out_for_delivery ─(open-box: all rejected)→ rejected_at_door     [auto return, full refund of lines]
out_for_delivery ─(agent: failed attempt, reason)→ delivery_failed ─(staff/customer)→ rescheduled → out_for_delivery
delivery_failed ─(admin)→ cancelled
confirmed|packing → cancelled
out_for_delivery ─(admin fallback: reason + photo)→ delivered (audit-logged)
```

Stock: committed at `packing → out_for_delivery` (goods leave the store); `rejected_at_door` and open-box rejects return stock as `return` (resellable) or `damage`.

### D.3 Shipment — courier

```
awaiting_transfer → confirmed → packing → ready_to_ship → awb_assigned → picked_up_by_courier
  → in_transit → out_for_delivery → delivered
in_transit|out_for_delivery → ndr ─(reattempt)→ out_for_delivery | ─(give up)→ rto_initiated
any courier state after picked_up → rto_initiated → rto_delivered   [stock back at origin; refund per policy]
confirmed|packing|ready_to_ship|awb_assigned → cancelled             [provider cancel if AWB]
```

Provider statuses map into these via per-provider tables in `packages/shipping`. Webhook/poll updates that would move backwards are recorded in `shipment_tracking_events` but do not transition.
Stock committed at `picked_up_by_courier`.

### D.4 Order status (derived, never set by hand except cancel)

Recomputed after every shipment transition, in the same transaction:

- all shipments `cancelled`/`expired` → `cancelled`
- all non-cancelled shipments `delivered` → `delivered`; if all accepted items later fully returned → `returned`
- some `delivered` → `partially_delivered`
- all non-cancelled in a "shipped" state (out_for_delivery, picked_up_by_courier, in_transit, ndr, ready_for_pickup*) → `shipped`; some → `partially_shipped`
- else any `packing` or later → `confirmed`; otherwise `placed`
  (*ready_for_pickup counts as "shipped" for customer display; documented in DECISIONS.)

### D.5 Other machines

- **Checkout session**: `open → payment_pending → paid | expired | failed`. `paid` happens exactly once (webhook or verified callback, whichever first, idempotent on `provider_payment_id`).
- **Reservation**: `active → committed | released | expired`.
- **Transfer**: `requested → approved → dispatched → received`, `requested|approved → cancelled`. Approve: source `reserved +` requested qty (reservation). Dispatch: release that hold, source `on_hand −` dispatched qty (transfer_out), dest `in_transit_in +`. Receive: dest `on_hand +` (transfer_in) by received qty, `in_transit_in −` dispatched; discrepancy note required if `qty_received ≠ qty_dispatched`. Cancel after approval releases the hold (DECISIONS D-036).
- **Return**: `requested → approved | rejected`, `approved → picked_up → received → refunded`. Open-box/cancellation returns start at `received`/`approved`.
- **Refund**: `pending → processing → processed | failed` (retry job for failed).
- **Stock count**: `draft → submitted → approved | rejected`; approval posts `adjustment` movements for variances.

---

## E. Core algorithms

### E.1 `resolveAvailability(items[], pincode)` (packages/core)

Input: `[{skuId, qty, deselectedComponentIds?}]`, pincode. Output per item:
`{ serviceable, pickupLocations: [{locationId, name, readyBy}], deliveryOptions: [{locationId, mode: own_delivery|courier, etaMinDays, etaMaxDays, feeHint}], best: {...} }`

1. Resolve pincode → city (pincodes table). Unknown pincode → not serviceable.
2. Candidate locations = service areas matching pincode/city/state/all_india (one query, cached 5 min).
3. Stock per (sku, candidate location): available = on_hand − reserved; virtual kits = min over **selected** components of ⌊available/qty⌋; pre-assembled kits = own row.
4. pickup = school stores in user's city with `pickup_enabled` and stock ≥ qty.
5. delivery: user-city store with own_delivery (fastest), else other stores/central via courier; rank by (ETA, then cost), keep top option per mode.
6. Cache per (pincode, sku) 60 s in an in-process LRU + `inventory_version` key; invalidated on stock change by bumping a version (no Redis needed; Redis adapter optional later).
   Same function powers listing filters (batched for a page of SKUs), PDP, cart revalidation, and checkout.

### E.2 Allocation (checkout)

- Pickup lines: fixed to the chosen store.
- Delivery lines, ship-together **off**: per line choose best location (own delivery > nearest courier) with a greedy pass that prefers fewer shipments when ETA ties. Split a line across locations only if no single location has full qty.
- Ship-together **on**: (1) any single location able to fulfil all delivery lines → one shipment; (2) else choose consolidation location = location covering the most value that can deliver to the pincode, plan `stock_transfers(reason=consolidation)` for the rest, shipment starts `awaiting_transfer`, ETA = transfer ETA + delivery ETA.
- Output stored in `checkout_sessions.allocation_plan`; admin may override before `packing`.

### E.3 Pricing order (packages/pricing, pure)

`MRP → selling price → best time-based offer per line (or combined if all matched offers are combinable) → coupon (respecting stackability, scope, min order on post-offer subtotal, cap) → shipping fee (per shipment rules; free_shipping coupon zeroes it) → GST breakup per line (inclusive: taxable = round(gross × 10000 / (10000 + rate_bp)), tax = gross − taxable; CGST/SGST split when seller state = place-of-supply state else IGST; shipping taxed at the highest line rate, documented) → integer paise rounding`.
Order-level discounts are apportioned to lines pro-rata by line value with largest-remainder rounding so lines sum exactly. Inputs include `now` explicitly (no hidden clock), evaluated in Asia/Kolkata.

### E.4 Reservation and anti-oversell

Reserve on checkout payment start, in one transaction:

```sql
UPDATE inventory_levels
   SET reserved = reserved + $qty, version = version + 1
 WHERE sku_id = $sku AND location_id = $loc AND on_hand - reserved >= $qty
RETURNING ...;   -- 0 rows → out of stock, whole transaction rolls back
```

Rows touched in a deterministic order (sku_id, location_id) to avoid deadlocks; plus ledger insert. Virtual kits reserve components. Expiry job (every minute, `FOR UPDATE SKIP LOCKED`) releases `active` reservations past `expires_at` unless the session is paid. A Vitest integration test fires N parallel checkouts against real Postgres for stock < N and asserts exactly `stock` succeed and the ledger reconciles.

---

## F. Phase-by-phase task list (SPEC §11)

Every phase ends with: `pnpm typecheck && pnpm lint && pnpm test`, seed refresh, update CLAUDE.md/DECISIONS.md, a manual QA checklist, and a commit to the working branch.

### Phase 1 — Foundation

1. Turborepo + pnpm workspace, `packages/config` (strict tsconfig, ESLint flat, Prettier), Conventional Commits (commitlint + lefthook).
2. `packages/logger`, env handling with Zod-validated `env.ts` per app; `.env.example` with comments.
3. `packages/db`: full Drizzle schema (section B, all tables now so later phases don't reshape), drizzle-kit migrations, hand-written SQL migrations for auth shim, helper functions, RLS policies, ledger immutability triggers, generated columns, exclusion constraints.
4. Local Postgres via `docker compose -f docker-compose.dev.yml`; CI runs Postgres service container.
5. `packages/auth`: interface + Supabase adapter + `fake` adapter (OTP printed to logs in dev); phone OTP login, email/password for staff; session → `{userId, roles[]}`; `requireRole()` helpers; middleware protecting `/admin`, `/store`, `/agent`.
6. `withUserContext()` and RLS smoke tests (customer can't read others' addresses; staff can't read other store's levels).
7. `apps/web` skeleton: Next.js 16, Tailwind 4 + shadcn/ui, `packages/ui-tokens`, `packages/i18n`, base layouts for shop/admin/store/agent, `/api/health`.
8. `apps/mobile` and `apps/worker` skeletons (build only; features in Phase 8 / later).
9. Seed: 1 central warehouse (Bengaluru), 3 school stores across 2 cities (2 in Bengaluru, 1 in Mysuru — see DECISIONS), pincode subset for those cities (+ loader for the full dataset), categories, ~50 SKUs incl. uniform variants and books, 3 kits, staff/admin/agent users, inventory.
10. GitHub Actions CI: install, lint, typecheck, test (with Postgres), build.

### Phase 2 — Catalog and locations

1. Admin CRUD: categories, products, SKUs, images (storage adapter), schools, kits (components, optional flags, pricing mode).
2. CSV import/export (products, SKUs, kits, prices) with dry-run + row-level error report.
3. Pincode loader (full dataset), locations + service areas admin (incl. radius → pincode materialisation).
4. Location detection: geolocation → reverse geocode (`packages/geo`, Nominatim adapter) → pincode; pincode modal fallback; IP prefill; cookie + header chip; default address for logged-in users.
5. `resolveAvailability` + unit/integration tests.
6. Storefront: home, category listing with filters + badges, search (Postgres FTS behind `SearchProvider`), PDP (variant picker, fulfilment options), kit page (component deselect), shop by school & class.
7. REST v1 catalog endpoints + OpenAPI + generated `api-client`.

### Phase 3 — Inventory

1. Inventory service: receive, adjust (manager), damage, ledger writes, rebuild-from-ledger + reconciliation test.
2. Transfers (request/approve/dispatch/receive, discrepancies, in-transit).
3. Stock counts (cycle count screens, variance approval).
4. Kit assemble/disassemble for pre-assembled kits.
5. Reservations + expiry job (pg-boss; cron route + worker), concurrency oversell test.
6. Low-stock alerts + reorder report; admin/store inventory screens and movements ledger view.

### Phase 4 — Pricing

1. `packages/pricing` pure engine; offers with tiered campaigns; best-single vs combinable rule (configurable).
2. Coupons: validation with typed error codes/messages, scopes, limits, first-order, school/segment, stackability.
3. Shipping fee rules; GST breakup (CGST/SGST vs IGST), rounding, apportioning.
4. Exhaustive tests incl. Jan 20% / Feb 15% / Mar 10% / none-from-Apr fixture, the 31 Jan 23:59:59 IST → 1 Feb 00:00 IST boundary, leap-year Feb 29, caps, min-order, kit with deselected components.
5. Admin: offer campaign tier builder + calendar preview; coupon CRUD; PDP strike-through + countdown label.

### Phase 5 — Cart and checkout

1. Cart (guest + user, merge on login), per-line fulfilment choice, revalidation on location change.
2. Checkout: address/pickup window, ship-together toggle + allocator, price summary, coupon.
3. Razorpay adapter (orders API, checkout, signature verify, webhooks with idempotency), COD behind flag.
4. Order creation on verified payment: commit reservations, create shipments, coupon redemption confirm, pickup codes, invoice numbers; GST invoice PDF, packing slip.
5. Order success page with pickup code + QR, My orders, order detail.

### Phase 6 — Fulfilment, own stores

1. Store panel: order queue, packing, ready-for-pickup, verify pickup (rate-limited, 5 tries → 15-min lock), handover.
2. Delivery agent flow (mobile-web): today's drops, map/call links, delivery OTP (generate, resend throttle, verify), GPS + photo POD, admin fallback with reason/photo.
3. Open-box checklist with per-item accept/reject, auto-return, partial refund; `rejected_at_door`.
4. Cancellations, returns (customer-initiated), refunds via Razorpay refunds API; pickup expiry job + reminders.
5. Agent assignment UI; admin allocation override before packing.

### Phase 7 — Couriers

1. `ShippingProvider` interface + Manual provider.
2. Shiprocket adapter (serviceability, rates, create, label, pickup, track, cancel, webhook) + status map.
3. Delhivery adapter + status map.
4. Webhooks `/api/v1/webhooks/shipping/:provider` (token/signature, idempotent), polling job every 3 h for active shipments.
5. Customer tracking timeline; admin NDR/RTO queue; label printing; AWB creation.

### Phase 8 — Mobile app

1. Expo customer app on `api-client`: all customer flows, location permission, secure storage.
2. Expo Notifications + deep links to orders.
3. Store mode (queue, packing, verify pickup keypad + QR scanner, stock lookup, cycle count).
4. Agent mode (drops, navigate, OTP, open-box with camera, POD).
5. EAS build profiles (development, preview, production), `API_BASE_URL` per profile, OTA updates.

### Phase 9 — Notifications and reports

1. Templated SMS/WhatsApp (MSG91, DLT template ids), email (Resend/SMTP), push; outbox sender job with retries; consent checks.
2. Reports: sales (day/location/category/school), offer & coupon performance, stock valuation, dead stock, fulfilment SLA; all CSV export.
3. Audit log viewer; dashboard widgets.

### Phase 10 — Hardening and deployment

1. Rate limiting on OTP/coupon/code endpoints (DB-backed), security review (OWASP ASVS checklist), RLS test matrix per role/table.
2. Performance: index review with `EXPLAIN`, availability caching, image CDN; Lighthouse budget for listing on 4G.
3. Sentry, backups, Vercel deploy (staging + prod Supabase), Vercel Cron.
4. `deploy/vps/`: docker-compose (web, worker, caddy, memory limits), setup.sh, GHCR build + SSH zero-downtime deploy with `/api/health`, nightly pg_dump to R2/S3 with rotation + restore drill, log rotation, uptime monitoring, Sentry release; DB options A/B/C documented.
