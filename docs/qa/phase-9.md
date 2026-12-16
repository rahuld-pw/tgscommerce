# Phase 9 — manual QA checklist (Notifications and reports)

Setup: `pnpm db:up && pnpm db:reset && pnpm db:seed && pnpm dev`. Also run the worker (`pnpm --filter @gk/worker dev`) or call the job by hand:

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/v1/cron/notifications-send
```

With the default fake providers nothing leaves the machine: sent messages are recorded in memory and appear as `sent` in the outbox.

Accounts: admin `admin@gurukulam.test` (Staff login tab, password `SEED_STAFF_PASSWORD`); customer: any mobile number, OTP = `FAKE_OTP_CODE`.

## Messages to customers

- [ ] Place a pickup order as a customer. `/admin/notifications` shows `order.placed` and `pickup.code` rows for SMS (plus email/push/WhatsApp if the customer allowed them), status **Queued**.
- [ ] Run the job. The rows become **Sent**. The outbox, the row's error and the server log never show the pickup code.
- [ ] Mark the order ready in the store panel → `shipment.ready_for_pickup` is queued and sent with the store name and the collect-by date.
- [ ] Out for delivery → `shipment.out_for_delivery` and `delivery.otp` (SMS/WhatsApp/email only, never push). Deliver → `shipment.delivered`. Refund → `refund.processed` with the amount in rupees.
- [ ] Set `NOTIFY_SMS=fake` and give a customer a phone number containing `fail` (database edit): the SMS row stays **Queued** with "Next try" about 1 minute later and the error shown; after 6 attempts it is **Failed**. **Retry** puts it back in the queue.
- [ ] Set `NOTIFY_WHATSAPP=none`: WhatsApp rows end **Skipped** ("channel not configured").
- [ ] A delivery OTP row queued after the delivery was completed is **Skipped** ("code no longer valid") instead of sending a dead code.

## Customer choices

- [ ] `/account` → "Messages from us": tick WhatsApp, untick App notifications, **Save choices** → "Your choices are saved." Reload: the boxes keep their state.
- [ ] Place another order: WhatsApp rows appear, push rows do not.
- [ ] `/admin/audit?entityType=profile` shows `profile.notification_preferences` with before/after.
- [ ] In the app (Account tab): the same four switches; flipping one saves at once and the web page shows the change.

## Templates

- [ ] `/admin/notifications/templates` lists every key with SMS, WhatsApp, email and push forms (no push for `pickup.code` / `delivery.otp`).
- [ ] Add `{{bogus}}` to a message → "unknown variables: bogus". Put `{{code}}` in a push message → refused.
- [ ] Change an SMS DLT id and save → "Template saved"; the audit log shows `notification_template.update`.
- [ ] Untick **Active** on the email template of `order.placed`: new orders no longer queue that email.

## Reports

- [ ] `/admin/reports` opens on Sales by day for the last 30 days. Switch to By location / category / school; totals equal the By day totals.
- [ ] Pick a location: only that location's orders count. Pick "from" after "to": a message explains it, no error page.
- [ ] **Download CSV**: opens in a spreadsheet, money columns in rupees with two decimals, headings in English.
- [ ] Offers and Coupons: place an order with a coupon, refresh → its code shows with the discount. Refunds shows the refund above.
- [ ] Stock valuation: one row per location; pick a location → one row per SKU, value at cost = on hand × average cost.
- [ ] Dead stock with 1 day: products received more than a day ago that have not sold show up.
- [ ] Fulfilment SLA: the location and mode of the orders above show shipments, hours to ready and completed counts.
- [ ] Logged in as store staff, `/admin/reports/csv?kind=stock` answers 403.

## Dashboard and audit

- [ ] `/admin` shows orders and revenue today, the 7-day bars (hover a bar for its amount), open shipments by status, low stock, refunds, returns, courier exceptions and failed messages; each tile links to its page.
- [ ] `/admin/audit`: filter by record type `order`, by action prefix `inventory.`, by actor email and by date; **Older entries** pages back; **Changes** shows before/after JSON.
