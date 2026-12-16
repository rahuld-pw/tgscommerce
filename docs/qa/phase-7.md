# Phase 7 — manual QA checklist (Couriers)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`, open http://localhost:3000. `SHIPPING_PROVIDERS=fake` (default) books with the test courier; payments use the fake provider. Staff log in on the "Staff login" tab with `SEED_STAFF_PASSWORD`:

- Warehouse: `staff.cwh-blr@gurukulam.test`, `manager.cwh-blr@gurukulam.test`
- Admin: `admin@gurukulam.test`

Customer: any mobile number, OTP = `FAKE_OTP_CODE`, pincode `400001` (Mumbai: only the central warehouse serves it, by courier). Order the uniform shirt with a Mumbai address.

## Booking

- [ ] Warehouse staff: `/store` → CWH-BLR → **Orders**. The shipment is under "To do". Start packing → Packed → "Ready to ship"; it is under "To book".
- [ ] The **Courier** card shows "Book with Test courier" with a "Courier and rate" list (Test Surface / Test Air with prices). Book → "AWB FK… booked"; the card shows the AWB, courier and "Pickup requested for <today>". The shipment moves to "Awaiting courier".
- [ ] Booking again (second tab) → "not waiting for a courier".
- [ ] "Print shipping label" opens a PDF with the AWB. Opening the label URL as the customer → 404; signed out → 401.
- [ ] "Booked elsewhere? Enter the AWB" on another order: empty AWB refused; `DTDC12345678` / `DTDC` saves; no label link (manual).
- [ ] "Handed to courier" → "With courier"; warehouse stock on hand drops (Stock / Movements show a sale).

## Tracking

- [ ] Admin: `/admin/orders/<shipment>` shows "Simulate courier scan (test courier)". Scan IN TRANSIT → "In transit"; OUT FOR DELIVERY → "Out for delivery". The courier scans list grows.
- [ ] Scan IN TRANSIT again after Out for delivery: the scan is listed, the status stays.
- [ ] On a fresh booked shipment, scan DELIVERED directly: it walks With courier → In transit → Out for delivery → Delivered (History shows "implied by a later scan"), stock is committed once.
- [ ] Customer order page: "Courier tracking" with the courier, AWB and scans; the status follows.
- [ ] `curl -X POST localhost:3000/api/v1/webhooks/shipping/fake -H 'x-api-key: wrong' -d '{}'` → 401. Sending the same scan twice (same body) answers `duplicate` the second time.

## NDR and RTO

- [ ] Scan UNDELIVERED → "Delivery issue" with "attempt 1" and the reason. `/admin/couriers` → "Delivery issues" lists it.
- [ ] Reattempt without a note → refused; with a note → "Instruction sent: Reattempt delivery". A new OUT FOR DELIVERY scan moves it on.
- [ ] Another UNDELIVERED, then "Return to origin" → "Returning to store" (under "Returning").
- [ ] Warehouse staff: "Parcel returned here" with a reason → "Returned to store"; stock back on hand; a return "Returned by courier" with the goods value (not the delivery fee) refunded; the order shows Cancelled.
- [ ] COD order (enable `cod_enabled`): the same RTO creates no refund.
- [ ] "Not collected" lists booked parcels not handed over after a day.

## Cancellation

- [ ] Admin cancels an "Awaiting courier" shipment: the booking is cancelled at the provider first, then stock is released and the order refunded. (With a real provider down, the cancel is refused and nothing changes.)

## Polling and jobs

- [ ] `curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/v1/cron/courier-tracking` → JSON with `checked` (the test courier returns no scans, so nothing moves).
- [ ] Worker (`pnpm --filter @gk/worker dev`) logs `courier-tracking` in its schedule.

## Real providers (before launch, with sandbox credentials)

- [ ] Shiprocket: set `SHIPPING_PROVIDERS=shiprocket`, `SHIPROCKET_*`; check rates, booking, label, pickup, tracking and cancel against the sandbox, and the webhook at `/api/v1/webhooks/shipping/rocket` with the token as `x-api-key`. Compare the status names with `status-maps.ts`.
- [ ] Delhivery: `SHIPPING_PROVIDERS=delhivery`, `DELHIVERY_*` with `DELHIVERY_BASE_URL=https://staging-express.delhivery.com`; same checks; set `locations.courier_pickup_ref` to the registered pickup location name.

## Checks

- [ ] `pnpm typecheck && pnpm lint && pnpm test` pass; `pnpm --filter @gk/web e2e` passes (includes `e2e/courier.spec.ts`).
- [ ] `select app.rebuild_inventory_levels(false)` returns 0 after the flows above.
