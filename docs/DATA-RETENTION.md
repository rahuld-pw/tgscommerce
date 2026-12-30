# Data retention policy — PenPencil Store

How long each kind of personal or operational data is kept, and how it is removed (SPEC §13, DECISIONS D-102). The customer-facing summary is in the privacy policy (`/privacy`, text in `packages/i18n/src/messages/en-legal.ts`). Keep the two in step.

**Status:** draft for legal review before launch. The 8-year figure follows the GST record-keeping rule: 72 months after the due date of the annual return for the year, so about 8 years from the invoice.

## Periods

| Data                                                                                  | Kept for                                  | How it goes                                                                    |
| ------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------ |
| Orders, order lines, invoices, payments, refunds, returns, shipments and their events | 8 years                                   | Manual archive job (not yet needed)                                            |
| Stock ledger (`inventory_movements`), audit log (`audit_logs`)                        | 8 years; append-only                      | Manual archive job                                                             |
| Delivery proofs (photos, GPS), open-box photos                                        | 8 years with the order (dispute evidence) | With the order                                                                 |
| Customer profile, addresses, student profiles                                         | While the account is active               | Account deletion request (below)                                               |
| Webhook payloads (`webhook_events`, processed)                                        | 90 days                                   | `data-retention` job                                                           |
| Code check attempts (`verification_attempts`: IP, actor)                              | 180 days                                  | `data-retention` job                                                           |
| Sent, failed or skipped messages (`notifications`: phone or email, payload)           | 180 days                                  | `data-retention` job                                                           |
| Sessions after expiry or revocation (`auth_sessions`: IP, user agent)                 | 30 days                                   | `data-retention` job                                                           |
| Guest carts with no checkout attempt                                                  | 90 days since last change                 | `data-retention` job                                                           |
| Push tokens not seen                                                                  | 270 days                                  | `data-retention` job (and at once when the provider reports them unregistered) |
| Search log (normalised words per day, no person)                                      | 400 days                                  | `data-retention` job                                                           |
| Shopping funnel (anonymous session steps per day, D-192)                              | 400 days                                  | `data-retention` job                                                           |
| Delivery person's live position (latest only, D-205)                                  | until the drop ends; swept after 1 day    | deleted on leaving out for delivery; `data-retention` job                      |
| App handoff codes, login and dev OTPs (after expiry), rate-limit windows              | 1 day                                     | `data-retention` job                                                           |
| Application logs (pino on stdout)                                                     | 14 days                                   | Docker log rotation / Vercel log retention                                     |
| Error reports (Sentry, scrubbed: no cookies, headers, bodies or codes)                | Sentry plan default (90 days)             | Sentry                                                                         |
| Database backups                                                                      | 14 daily + 8 weekly                       | `deploy/vps/backup.sh` rotation / Supabase PITR                                |

Pickup codes and delivery OTPs are never stored in plain text: only the HMAC hash and an AES copy for resending (D-058). They stay with the shipment record.

## The job

`data-retention` (`packages/jobs/src/registry.ts`, daily at 03:40 IST) calls `purgeExpiredData()` (`packages/core/src/retention.ts`).

- It deletes in batches of 5,000, at most 20 batches per table per run, so a backlog clears over a few nights without long locks.
- Periods live in `RETENTION_DAYS`. Change them there, in this table and in the privacy policy together.
- On Vercel it runs through `/api/v1/cron/data-retention`. On the VPS the worker runs it.

## Account deletion requests

Customers ask by email (privacy policy, "Your rights"). There is no self-service button yet. The procedure:

1. Verify the request comes from the account's phone number: reply by SMS or call.
2. If an order is still open (not delivered, collected, cancelled or refunded), finish it first.
3. In the database, as the owner role, in one transaction:
   - Set `profiles.full_name`, `email` and `phone` to null, and set `is_blocked = true`.
   - Delete the user's `addresses`, `student_profiles`, `push_tokens`, `auth_sessions` and carts.
   - Set all consents false.
4. Orders stay, because tax law requires them. Their snapshots keep the delivery address and name printed on the invoice.
5. Write an `audit_logs` row (`action = 'account.erased'`, entity the profile id) and reply within 30 days of the request.

Automating this as an admin action is a follow-up once the legal text is final.

## Backups and deleted data

Deleted rows remain in backups until those backups rotate out (at most about 8 weeks). A restore from backup must re-run the `data-retention` job and re-apply account erasures made after the backup date. Keep the erasure audit rows for that reason.
