# Decisions and assumptions

Format: each entry says what was decided, why, and whether it is **Confirmed** (by the product owner) or **Assumed** (my default; change it by editing this file and telling Claude).

## Open decisions from SPEC §14 (proposed defaults, need your confirmation)

| # | Question | Proposed default | Status |
|---|---|---|---|
| 1 | COD allowed? Which modes? | Feature flag `cod_enabled`, **off** at launch. When on: allowed for own-store delivery and store pickup ("pay at store") only, max order ₹3,000; not for courier. | Assumed |
| 2 | Uncollected pickup after N days? | `pickup_expiry_days = 7`; reminders on day 3 and day 6; on expiry the shipment is `expired`, stock released, **full refund** to source. | Assumed |
| 3 | Shipping fee rules | Pickup: free. Own-store delivery: ₹40, free above ₹499. Courier: weight slabs (₹60 ≤ 500 g, +₹30 per extra 500 g), free above ₹999. All rows in `shipping_fee_rules`, editable by admin. | Assumed |
| 4 | Offers + coupons stacking | Per-entity flags decide (`offer.stackable_with_coupons`, `coupon.stackable_with_offers`). If either says no, the engine computes both options (offer only vs coupon only) and applies the better for the customer ("best of both"). | Assumed |
| 5 | Return window per category | Uniforms/dress: 7 days, unworn, size exchange allowed. Books: 7 days, damaged/wrong only. Kits: 7 days per component, damaged/wrong only. Stationery: 7 days, damaged/wrong only. Stored per category (`return_window_days`, `return_policy`). | Assumed |
| 6 | School products only after enrolment verification? | **No** at launch: anyone can browse/buy school products. `schools.requires_verification` flag exists for later. | Assumed |
| 7 | SMS/WhatsApp provider; maps provider | MSG91 for SMS (DLT templates) + WhatsApp; Resend for email; OpenStreetMap Nominatim for reverse geocoding (Google adapter ready behind the same interface; Nominatim's usage policy limits ~1 req/s so results are cached per lat/lng grid). | Assumed |

## Architecture and domain assumptions

- **D-001 Order created only after verified payment.** A `checkout_sessions` row holds the pricing snapshot, allocation plan and reservations while payment is pending; the `orders` row is created when payment is verified (webhook or signature-verified callback, idempotent). Matches SPEC §8.2.4 and keeps abandoned payments out of the orders table. *Assumed.*
- **D-002 A kit is a product of type `kit` with one SKU.** Lets cart, pricing, offers, reservations, and pre-assembled kit stock reuse SKU-level code. Virtual kits have no `inventory_levels` row for the kit SKU. *Assumed.*
- **D-003 Pickup terminal state.** The spec's `picked_up (delivered)` is modelled as `delivered` with event meta `handover=pickup`, so order derivation has one "done" state. *Assumed.*
- **D-004 `ready_for_pickup` counts as "shipped"** when deriving order status for the customer. *Assumed.*
- **D-005 Stock commit point.** Reservation at payment start → on successful payment reservations become order allocations (still `reserved`) → stock leaves `on_hand` when goods physically leave: pickup handover, own-delivery `out_for_delivery`, courier `picked_up_by_courier`. Cancellation before that just releases the reservation. *Assumed.*
- **D-006 RLS + server checks.** App queries run under `set local role authenticated` with JWT claims (so RLS applies to the server too); privileged domain operations run as the service role after explicit authorisation and always write audit rows. A small `auth` shim migration makes the same policies run on plain Postgres. *Assumed.*
- **D-007 No Redis.** Caching is in-process LRU with version-key invalidation; rate limits and jobs are Postgres-backed (pg-boss). Keeps the 8 GB VPS footprint small. A Redis adapter can be added later. *Assumed.*
- **D-008 Code hashing.** Pickup codes and delivery OTPs are stored as HMAC-SHA256 with a server pepper (`CODE_PEPPER`), since a plain hash of a 6-digit code is trivially reversible. Only the last 2 digits are stored in clear as a hint. *Assumed.*
- **D-009 Money.** Integer paise everywhere; GST rate in basis points; prices are GST-inclusive; order-level discounts are apportioned to lines pro-rata with largest-remainder rounding. Shipping is taxed at the highest GST rate among the shipment's lines. *Assumed — please confirm the shipping-GST rule with your accountant.*
- **D-010 Invoice numbering.** Per seller location per Indian financial year (`<LOC>/<YY-YY>/<seq>`), max 16 chars per GST rules. *Assumed.*
- **D-011 Offer resolution.** Default `best_single`: the single best offer per line; offers marked `combinable` combine only with other combinable offers; caps applied per offer. Configurable via `settings.offer_resolution`. *Assumed.*
- **D-012 Seed geography.** Central warehouse in Bengaluru; school stores: 2 in Bengaluru, 1 in Mysuru (2 cities). *Assumed; tell me your real cities and I'll change the seed.*
- **D-013 Grades** stored as smallint: −2 Nursery, −1 LKG, 0 UKG, 1–12. *Assumed.*
- **D-014 Local dev without keys.** Every provider (auth, payments, shipping, notifications, geo, storage) has a `fake` adapter selected by env so the whole app runs locally and in CI without third-party accounts. *Assumed.*
- **D-015 Polling interval** for courier tracking: every 3 hours for active shipments (spec says 2–4 h). *Assumed.*
