# Phase 6 — manual QA checklist (Fulfilment, own stores)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`, open http://localhost:3000. Payments use the fake provider. Staff log in on the "Staff login" tab with `SEED_STAFF_PASSWORD`:

- Bengaluru North: `staff.gk-blr-n@gurukulam.test`, `manager.gk-blr-n@gurukulam.test`, agent `agent.gk-blr-n@gurukulam.test`
- Admin: `admin@gurukulam.test`

Customers: any mobile number, OTP = `FAKE_OTP_CODE`. Use pincode `560094` and the uniform shirt (no seeded offers). Keep the customer in one browser and staff in another (or a private window).

## Pickup

- [ ] Customer: order the shirt for pickup at Bengaluru North. The order page shows the pickup code and QR.
- [ ] Staff: `/store` → GK-BLR-N → **Orders**. The new shipment is under "To do". Open it: items, customer phone (tap to call), "Packing slip (PDF)".
- [ ] "Start packing" → status "Being packed". "Ready for pickup" → status "Ready for pickup" with a collect-by date 7 days out. The customer's page shows "Ready for pickup".
- [ ] **Pickup desk**: a wrong code with the shipment number → "that pickup code is not right"; 5 wrong tries → locked for 15 minutes (the shipment page shows "Locked … until"). The customer can still see their code.
- [ ] With the right code (typed alone, or the QR text `GKPICKUP:<shipment>:<code>`) the match shows the items; "Hand over" → "Handed over". The shipment is Delivered, stock on hand at North drops by 1, and the customer's code is gone.
- [ ] Another store's staff (e.g. `staff.gk-blr-s@…`) cannot open the North shipment (404).

## Own delivery

- [ ] Customer: order the shirt "Deliver to me" with an address in 560094, and tick open-box in the cart.
- [ ] Staff: open the shipment, assign the North agent, Start packing, "Out for delivery". The customer's page shows the 6-digit **Delivery OTP** and "Cancel order" is gone.
- [ ] Agent (phone-sized window): `/agent` lists the drop with Call and "Open in Maps" links. Open it.
- [ ] Open-box: mark the item Rejected without a photo → refused. With a reason and a photo → "Checklist saved".
- [ ] Wrong OTP → "not right"; resend OTP shows sends left. Right OTP (+ optional photo, "Attach my location") → "Returned at the door". The customer sees "Returned at door" and a refund of the full amount including delivery.
- [ ] Repeat with everything OK → Delivered, no refund. The shipment page (staff/admin) shows the proof with GPS and the photo; opening the photo URL signed out → 401, as the customer → 404.
- [ ] "Could not deliver" with a reason → "Delivery attempt failed"; staff reschedule for tomorrow → "Rescheduled"; "Out for delivery" again issues a new OTP. Stock dropped only once (store stock page).

## Cancellations and refunds

- [ ] Customer cancels an order before packing (reason required): status Cancelled, the refund shows "Refunded", stock reservation released.
- [ ] After packing starts, the customer has no cancel button; admin `/admin/orders/<shipment>` can still "Cancel shipment" with a reason.
- [ ] `/admin/refunds` lists failed and manual refunds; "Retry now" for provider refunds, "Mark paid" (with a note) for COD.

## Returns

- [ ] After a delivered shirt order, the customer's page shows "Return items" (until date). Request 1 with "Size or fit" → "Return requested".
- [ ] Staff sees it under **Returns**; staff can't approve (manager or admin only). Manager approves (rejecting needs a note); "Collected from customer"; "Receive" with condition. Resellable → stock back on hand; Damaged → back on hand then written off (both in Movements). The refund is created and the return shows "Refunded".

## Admin

- [ ] `/admin/orders`: every location, filters and search by order/shipment/phone.
- [ ] Reallocate a confirmed delivery shipment from North to South (South must have the stock): the holds move, the agent is cleared, the invoice number changes (old one voided), and the total is unchanged.
- [ ] "Mark delivered without OTP" on an out-for-delivery shipment needs a reason and a photo; it is audited.

## Jobs

- [ ] `curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/v1/cron/pickup-expiry` and `/refund-retry` return `ok: true`. Set a ready pickup's `pickup_expires_at` to the past in SQL, run pickup-expiry again: status "Not collected", full refund, stock released.
- [ ] `select app.rebuild_inventory_levels(false)` returns 0 after all of the above.
