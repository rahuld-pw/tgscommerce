# Phase 5 — manual QA checklist (Cart and checkout)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`, open http://localhost:3000. Payments use the **fake provider** (`PAYMENTS_PROVIDER=fake`): the payment page shows "Pay successfully" / "Simulate a failed payment" and no money moves. Customer login: any mobile number, OTP = `FAKE_OTP_CODE`. The demo customer `+919900000001` has a saved Bengaluru address.

Uniforms and bags carry no seeded offers, so their totals do not depend on the date.

## Cart (signed out)

- [ ] Choose pincode `560094`. Open `/p/uniform-shirt`: "How do you want it?" lists delivery and pickup at the Bengaluru North and South schools. Add size 22 for delivery: "Added to cart · View cart", and the header shows Cart 1.
- [ ] Add the same shirt again: the cart still has one line, quantity 2. Add it for pickup at Bengaluru North: a second line.
- [ ] In `/cart` change the quantity, switch a line between delivery and pickup, and remove a line: the totals and the "Your order arrives in …" plan update after each change.
- [ ] Tick "Open-box delivery" on a Gurukulam-delivery line: it stays ticked after a reload.
- [ ] Change the pincode to `110001` (not served): delivery lines show "Cannot be delivered to your pincode" and checkout is blocked until they are fixed or removed.
- [ ] Apply `FREESHIP` (min ₹300): delivery becomes free. Apply `NOPE`: "Invalid coupon code". `WELCOME50` while signed out: "Log in to use this coupon".

## Login merge

- [ ] With items in the guest cart, click "Log in to check out" and log in as the demo customer: you land on `/checkout` and the cart holds the guest items added to the customer's earlier lines (quantities added, max 99).

## Allocation

- [ ] With a Bengaluru North-only item and a warehouse-only item in the cart, ship-together off: two shipments with their own ETAs.
- [ ] Turn on "Ship everything together": one shipment, "Your order arrives in one part", ETA later by the consolidation days (2).

## Checkout and payment

- [ ] `/checkout` shows the saved addresses (the default ticked), "Add a new address" with a pincode check (an unknown pincode is refused), the shipments and the totals.
- [ ] A pickup-only cart says "All items are for pickup; no address needed."
- [ ] "Place order and pay ₹…" opens the payment page with the same amount. "Simulate a failed payment" shows the error and keeps the hold; "Pay successfully" lands on the order page with "Thank you! Your order is placed."
- [ ] Order page: order number `GK-YYMMDD-NNNNN`, one card per shipment with status, ETA (delivery) or ready date and collect-by date (pickup), the items, "Invoice … (PDF)" and the price breakup matching the checkout total.
- [ ] Pickup shipments show a 6-digit pickup code and a QR code. The code is not in the order list or notifications.
- [ ] Open the invoice PDF: GSTIN, invoice number like `BLRN/26-27/00001`, HSN, taxable value, CGST/SGST per line and for delivery, total in words.
- [ ] `/account/orders` (and "My orders" in the header) lists the order newest first. After the order, the ordered lines are gone from the cart.
- [ ] Log in as another customer and open the first customer's `/orders/<no>` and invoice URL: "page not found" / 404.
- [ ] Press "Place order" twice quickly: only one session and one order are created.
- [ ] Start a checkout, then "Cancel and return to cart": the stock hold is released (store panel → stock shows reserved back to the previous value).

## Stock holds

- [ ] Set an item's stock at Bengaluru North to 1 (store panel → receive/adjust). Start a checkout with it in one browser; in another browser another customer's checkout of the same item fails with "Your cart changed (stock or delivery options). Please review it.".
- [ ] After 15 minutes without paying, the `reservation-expiry` job (`curl -H "Authorization: Bearer $CRON_SECRET" localhost:3000/api/v1/cron/reservation-expiry`) releases the hold; the payment page then says "This payment session expired …".

## COD (optional)

- [ ] As admin, set `cod_enabled` to `true` (settings table). A delivery order shows "Cash on delivery"; placing it goes straight to the order page with "Payment: Cash on delivery". A pickup-only order does not offer COD, and the API refuses it.

## Staff and API

- [ ] As `staff.gk-blr-n@gurukulam.test`, open `/api/v1/shipments/<shipment id>/packing-slip` for a Bengaluru North shipment: a PDF with the items to pick (kits listed by component). For a Mysuru shipment: 403.
- [ ] `POST /api/v1/webhooks/razorpay` with a wrong `X-Razorpay-Signature`: 400. Sending the same valid event twice is processed once (`duplicate` on the second).
- [ ] `/api/v1/openapi.json` lists the cart, addresses, checkout, orders and invoice endpoints.

## Ledger

- [ ] After the checks, `select app.rebuild_inventory_levels(false)` returns 0 (and the admin "Check ledger" button reports no differences).
