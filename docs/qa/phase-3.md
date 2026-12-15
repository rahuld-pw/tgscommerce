# Phase 3 — manual QA checklist (Inventory)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`, open http://localhost:3000 and use "Staff login" with `SEED_STAFF_PASSWORD` from `.env`.

Seeded staff (one of each per school store; codes `gk-blr-n`, `gk-blr-s`, `gk-mys`):

- `manager.gk-blr-n@gurukulam.test` (store manager, Bengaluru North)
- `staff.gk-blr-n@gurukulam.test` (store staff, Bengaluru North)
- `admin@gurukulam.test` (super admin, also operates the central warehouse CWH-BLR)

## Store panel basics

- [ ] As `staff.gk-blr-n`, `/store` shows only the Bengaluru North card, with low-stock / open transfers / open counts badges.
- [ ] Open it: the Stock tab lists SKUs with on hand, reserved, available, in transit and reorder level; low-stock rows come first. "Low stock only" and search work. Searching for a SKU never stocked here (ATLAS at Bengaluru North) still finds it, with 0 on hand.
- [ ] Open a SKU: it shows stock figures and its movement history. As staff you see "Only the store manager or an admin can change stock here" and no adjust form.
- [ ] Change the URL to another store's id: you get a 404, not their data.

## Manager actions (log in as `manager.gk-blr-n`)

- [ ] SKU page → Adjust: −1 with a reason. The figures and the movement list update; the reason appears in Movements.
- [ ] Damage with a positive number is refused. Damage more than "available" is refused with a clear "not enough stock" message.
- [ ] Set a reorder level above the current stock: the SKU shows "Low stock" and appears in the Reorder report with a suggested quantity of 2 × level − available − in transit.
- [ ] Receive goods: supplier + lines like `ERASER, 10, 12.50`. On hand goes up by 10; the receipt appears under "Recent receipts". A bad line (`ERASER, ten`) or an unknown code is reported by line and nothing is saved.

## Transfers

- [ ] As `manager.gk-blr-n` → Transfers → request from CWH-BLR: `ERASER, 3` and `PENCILS-HB, 2`. You land on the transfer page, status Requested.
- [ ] As `admin@…` → Admin → Transfers → open it → Approve. In the warehouse's stock, ERASER's reserved goes up by 3.
- [ ] Dispatch with PENCILS-HB changed to 1: status "In transit"; the warehouse's on hand drops; Bengaluru North shows ERASER "In transit 3".
- [ ] As `staff.gk-blr-n` open the transfer and receive 2 ERASER without a note: refused. Add a note: status Received, the note shows on the line, on hand goes up by what was received and in transit returns to 0.
- [ ] A request made by the source store's manager (e.g. North → South by `manager.gk-blr-n`) is approved immediately. Cancelling it (as `manager.gk-blr-s`) releases the hold.
- [ ] `staff.gk-blr-n` cannot see a transfer between CWH-BLR and Mysuru.

## Stock counts

- [ ] As `staff.gk-blr-s` → Stock counts → start a count for "— Notebooks": only notebooks are listed, with "Expected" = current on hand.
- [ ] Enter a lower number for one line and Save; then (as manager) make a −1 adjustment on the same SKU; then as staff Submit for approval. Staff cannot approve.
- [ ] As `manager.gk-blr-s` approve: on hand = (on hand at approval) + (counted − expected). Movements show an "Adjustment" from the count.
- [ ] A rejected count changes nothing.

## Kits

- [ ] As `staff.gk-mys` → Assemble kits: KIT-MYS-8 shows kits on hand and "Can build" from component stock. Assemble 1: kit stock +1, each component goes down by its quantity. Enter −1 to break one up again.
- [ ] Building more than "Can build" fails with "not enough stock" and changes nothing.

## Admin and jobs

- [ ] Admin → Inventory: one row per location with totals; "Open" goes to that location's store pages. "Check ledger" reports "Levels match the ledger and in-transit transfers."
- [ ] Reorder report lists all locations; "Download CSV" opens in Excel/Sheets.
- [ ] Movements: filter by location and type; "Older →" pages back.
- [ ] Cron route: `curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/v1/cron/reservation-expiry` returns `{"ok":true,…}`; without the header it returns 401.
- [ ] Worker: `pnpm --filter @gk/worker dev` logs three scheduled jobs (`system-heartbeat`, `reservation-expiry`, `inventory-reconcile`).
- [ ] `audit_logs` has a row for every change above (`select action, entity_type, created_at from audit_logs order by created_at desc limit 30;`).
