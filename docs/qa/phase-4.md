# Phase 4 — manual QA checklist (Pricing)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`, open http://localhost:3000. Admin pages: "Staff login" as `catalog@gurukulam.test` (central admin) with `SEED_STAFF_PASSWORD` from `.env`.

Seeded pricing (all times IST):

- **Winter stationery sale**: 1–31 Dec 2026, 10% off stationery, max ₹100 per order, works with coupons.
- **Early-bird session sale 2027**: textbooks and kits, 20% in January, 15% in February, 10% in March, nothing from 1 April. Not usable with coupons.
- Coupons: `WELCOME50` (₹50 off, first order, min ₹500), `GURUKULAM10` (10%, max ₹200, families of the seeded schools, not usable on offer items), `FREESHIP` (free delivery, min ₹300).
- Delivery fees: pickup free; Gurukulam delivery ₹40, free from ₹499; courier ₹60 up to 500 g, +₹30 per further 500 g, free from ₹999.

## Shelf prices

- [ ] In December, open `/c/stationery`: cards show the offer price, the MRP struck through and "10% off till 31 Dec".
- [ ] Open `/p/watercolours`: the same on the product page. Textbooks show no offer (the early-bird sale starts 1 Jan).
- [ ] Open a kit (`/kits/kit-blr-south-5`), untick the optional atlas: the price drops and any offer stays applied to the new price.

## Offer campaign builder (`/admin/offers`)

- [ ] The list shows both seeded campaigns with status (Live / Scheduled), the current and next tier and the run window.
- [ ] Open "Early-bird session sale 2027": the calendar shows January, February and March in three colours, nothing from April. The tier table has 1 Jan 00:00 → 1 Feb 00:00, etc.
- [ ] Create a campaign: tier 1 from an hour ago to 5 hours from now at 50%, label "Flash 50%"; tier 2 starting where tier 1 ends at 10%, no end; "Applies to" `sku: watercolours`. After saving you land on its page with status Live.
- [ ] `/p/watercolours` now shows ₹55, MRP ₹120 struck through, "Flash 50%" and "Ends in 4h …" (the countdown ticks each minute).
- [ ] Try a third tier that overlaps tier 1: saving is refused ("tiers are invalid"). An unknown scope line (`category: nope`) is refused with the line number.
- [ ] Deactivate the campaign: the product page goes back to its previous price within a refresh.
- [ ] Log in as a store manager and open `/admin/offers`: access is refused.

## Coupons (`/admin/coupons`)

- [ ] Create `TEST20`: flat ₹20, minimum order ₹200, applies to `category: stationery`. Saving `test20` again as a new coupon is refused (codes are case-insensitive and unique).
- [ ] The list shows type, minimum, validity, uses and status. Edit it to inactive: the status changes.

## Server-side coupon check (`POST /api/v1/pricing/quote`)

Use the API with a SKU id from `/api/v1/products/watercolours` (e.g. with curl, or the browser console: `fetch('/api/v1/pricing/quote', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({lines: [{skuId, quantity: 1}], couponCode: 'TEST20'})}).then(r => r.json())`).

- [ ] 1 × watercolours with `TEST20` → `couponProblem.message` "Minimum order ₹200". 3 × → the coupon applies, `discountPaise` 2000.
- [ ] `WELCOME50` signed out → "Log in to use this coupon". `NOPE` → "Invalid coupon code".
- [ ] Sending `unitPricePaise` in a line changes nothing: the server price comes back.
- [ ] Totals: taxable + CGST + SGST (+ IGST) equals the total.
- [ ] More than 20 coupon checks within 10 minutes → HTTP 429 "Too many coupon attempts".

## Delivery fees (`/admin/shipping-fees`)

- [ ] The three seeded rules show. Change the Gurukulam delivery fee to ₹30 and save; change it back.
- [ ] Add a rule with a step but no step fee: refused.

## Automated coverage

- `pnpm --filter @gk/pricing test`: the Jan/Feb/Mar/April fixture, 31 Jan 23:59:59 → 1 Feb 00:00 IST switch, 29 Feb 2028, caps, minimum order, best of both, kit with removed items, GST rounding, delivery steps, apportioning and random-cart invariants.
- `pnpm --filter @gk/core test` (`pricing.int.test.ts`): shelf prices from the database by date, cart quotes, coupon rules against real usage, admin writes with audit and permissions.
- `pnpm --filter @gk/web e2e` (`pricing.spec.ts`): tier builder → product page offer and countdown → deactivate; coupon create + API check; fee rules.
