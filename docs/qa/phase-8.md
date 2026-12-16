# Phase 8 — manual QA checklist (Mobile app)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev` (web + API on port 3000). Start the app with `EXPO_PUBLIC_API_BASE_URL=http://<your LAN IP>:3000 pnpm --filter @gk/mobile dev` and open it in a development build (`eas build --profile development`) on an Android phone and an iPhone. Camera, push and the payment browser need a real device.

Accounts: customer — any mobile number, OTP = `FAKE_OTP_CODE`. Staff (Staff login tab, password `SEED_STAFF_PASSWORD`): `staff.gk-blr-n@gurukulam.test`, `manager.gk-blr-n@gurukulam.test`, `agent.gk-blr-n@gurukulam.test`.

## Shopping

- [ ] First launch: "Set your location". **Use my current location** asks for permission; allowing it shows "Deliver to <pincode> · <city>". Denying shows "Location permission was denied…"; typing `560094` works.
- [ ] Home lists schools, categories and products with prices and "Pickup today / Delivery in …" badges for the pincode. Pull to refresh works.
- [ ] Search "geometry": results, sort chips change the order. Category and school pages load; a school's class chips switch the kit and booklist.
- [ ] Product page: options (size) switch the SKU and price; "Pickup and delivery" lists stores and delivery. **Add to cart** → "Added to your cart".
- [ ] Kit page: untick an optional item → the price drops (server quote) and "Removed items: −₹…" shows. Add to cart.
- [ ] Cart: quantity +/−, remove, switch a line between delivery and a pickup store, "Ship everything together", coupon apply/remove (a bad code shows the reason). Totals match the web cart for the same items.
- [ ] As a guest, **Log in to check out** → OTP login → back on the cart with the same items (guest cart merged).

## Checkout and payment

- [ ] Checkout with a delivery line: pick or add an address; with only pickup lines: "no address needed".
- [ ] Cash on delivery (if enabled) → the order page opens at once.
- [ ] Pay online → the browser opens the payment page already signed in (no login prompt). Pay with the test button → the order page shows **Back to the Gurukulam app** → tapping it returns to the app's order screen.
- [ ] Close the browser without paying → "Waiting for the payment…" with **Open the payment page again** and **check status**. Paying later still places the order.
- [ ] Opening the same handoff link a second time (copy it from the browser) lands on the login page.

## Orders

- [ ] Orders tab lists the new order. A pickup order that the store marked ready shows the 6-digit code and a QR; a delivery out for delivery shows the delivery OTP.
- [ ] Cancel before packing → "Your order is cancelled…" and a refund line (prepaid).
- [ ] After delivery: **Return items** → quantity + reason → "Return requested".
- [ ] **Invoice and details on the web** opens the web order page signed in.

## Push and deep links

- [ ] After login the app asks for notification permission (development/production builds). Account → "Turn on notifications" shows the state.
- [ ] `select token, platform from push_tokens` shows the device. Log out → the row is gone.
- [ ] Send a test push with the Expo push tool to that token with data `{"url":"gurukulam://orders/<order no>"}` → tapping it opens that order. A URL like `gurukulam://admin` is ignored.
- [ ] `npx uri-scheme open gurukulam://orders/<order no> --android` (or tap a link) opens the order screen.

## Store mode

- [ ] Log in as `staff.gk-blr-n@…` → the app opens in **Store mode** at GK-BLR-N (only that store). The "⋯" menu switches to shopping or signs out.
- [ ] Queue: filter chips and search by order number. Open a confirmed shipment → **Start packing** → **Ready for pickup** (pickup) or assign an agent and **Out for delivery** (our delivery). A stale screen (changed on the web meanwhile) shows an error and reloads.
- [ ] Pickup desk: type a wrong code → "that pickup code is not right · 4 tries left". Scan the customer's QR → the match card with items → **Hand over** → "Handed over (order …)". The customer app shows "Delivered".
- [ ] Scanning a non-Gurukulam QR shows "That QR code is not a Gurukulam pickup code."
- [ ] Stock: search "SHIRT", "Low stock only", paging. Numbers match the web stock page.
- [ ] Counts: start a count, enter quantities, **Save counts** (differences shown), **Submit for approval** (only when every line is counted). Approve it as the manager on the web; the app shows "Approved".
- [ ] As `staff.gk-blr-n`, the API refuses another store's data: no other store appears in the list.

## Delivery mode

- [ ] Log in as `agent.gk-blr-n@…` → **Delivery mode** lists assigned drops; COD drops show "Collect ₹… in cash".
- [ ] Call and **Open in Maps** work. **Start delivery** on a packed drop moves it to "Out for delivery" (customer gets the OTP).
- [ ] Open-box drop: mark one item **Rejected** — "Save checklist" stays disabled until a photo is taken; saving shows the result.
- [ ] Wrong OTP → "that OTP is not right · n tries left". Correct OTP with a photo and "Attach my location" → "Delivered. Thank you!"; the web shipment shows the proof photo and GPS.
- [ ] With location permission denied, delivery still completes (no GPS on the proof).
- [ ] **Could not deliver** → reason, photo → "Delivery attempt failed"; the store sees it under "Failed".
- [ ] **Resend OTP** shows the remaining sends and stops at 0.

## Builds

- [ ] `pnpm --filter @gk/mobile typecheck lint test` pass; `npx expo export --platform android --platform ios` bundles both.
- [ ] `eas build --profile preview --platform android` produces an installable APK that talks to the staging API; it installs next to the production app (different package id).
- [ ] `eas update --channel preview` with a visible text change → the preview app picks it up on the next launch.
