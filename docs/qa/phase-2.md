# Phase 2 — manual QA checklist (Catalog and locations)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`, open http://localhost:3000.
Staff logins use `SEED_STAFF_PASSWORD` from `.env`: `admin@gurukulam.test` (super admin), `catalog@gurukulam.test` (central admin).

## Location

- [ ] On first visit the header chip says "Choose your location". Nothing asks for browser location on page load.
- [ ] Open the chip and enter `999999`: you get a "we do not deliver here yet" message. Then enter `560094`: the chip shows "560094, Bengaluru".
- [ ] Tap "Use my location" and allow it: the chip picks the nearest known pincode. If you deny it, you get a clear message and can still type a pincode.
- [ ] Clear the location, log in as the demo customer (`+919900000001`): the chip falls back to the default address's pincode.
- [ ] Change the pincode to `570017` (Mysuru) and then `600001` (Chennai): badges and listings change accordingly.

## Storefront

- [ ] Home: "Shop by category", "Shop by school" and school kits sections load. Badges match the chosen pincode.
- [ ] Category `/c/stationery`: filters (pickup/delivery, kits/items, price range), sort and paging work, and the URL updates. On a phone the filters fold away behind a "Filters" toggle.
- [ ] Search for `mathmatics` (typo): maths books still appear.
- [ ] Product `/p/uniform-shirt`: picking a size changes the price and availability. Fulfilment options list pickup / own delivery / courier with ETAs for your pincode.
- [ ] Kit `/kits/kit-blr-south-5`: untick an optional component (e.g. the atlas) and the price drops. Required components can't be unticked.
- [ ] Schools `/schools` → a school → class: shows that school's kits and products for that class.
- [ ] With pincode `600001`, the Class 8 CBSE Kit disappears from `/c/kits` (not serviceable there).

## Admin (log in as `catalog@gurukulam.test`)

- [ ] Categories: create a sub-category, then move it under another parent; the breadcrumb/path updates. Moving a category under its own child is refused.
- [ ] Products: create a product, add a SKU with price above MRP (refused with a clear message, fields stay filled), fix it, save. Upload a JPEG/PNG image; a non-image or a file over 5 MB is refused. Reorder and delete images.
- [ ] Change a component SKU's price and check that a `components_minus_discount` kit using it is re-priced.
- [ ] Kits: create a kit with component lines `CODE, qty[, optional]`; an unknown code or a kit used as a component is refused.
- [ ] Schools: create and edit a school; it shows on `/schools`.
- [ ] Locations: as `catalog@…` the page is read-only. As `admin@…`, edit pickup hours, add/remove a service area, set a 5 km radius and "Generate pincodes"; manual rows stay untouched.
- [ ] Import / export: export products, kits and prices CSV and open them in Excel/Sheets (₹ values, GST %). Edit a price, import with "Dry run" (shows "Check passed … N updated", nothing changes), then import for real. Put an error in one row: the report names the line and nothing is written.
- [ ] Every change above appears in `audit_logs` (`select action, entity, created_at from audit_logs order by created_at desc limit 20;`).

## API

- [ ] http://localhost:3000/api/v1/openapi.json loads. `GET /api/v1/products?pincode=560094` returns products with badges; `GET /api/v1/pincodes/560094` returns Bengaluru.
- [ ] Response headers: with `?pincode=` the response is `public, s-maxage=…`; without it (cookie only) it is `private, no-store`.
