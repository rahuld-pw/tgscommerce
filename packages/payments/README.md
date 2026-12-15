# @gk/payments

Payment gateway behind a `PaymentProvider` interface (CLAUDE.md: external services have real +
fake adapters).

- `razorpay`: Orders API (`POST /v1/orders`), Standard Checkout signature check
  (`HMAC_SHA256(order_id|payment_id, key_secret)`), webhook signature check
  (`HMAC_SHA256(raw body, webhook_secret)` in `X-Razorpay-Signature`, event id in
  `X-Razorpay-Event-Id`) and refunds (`POST /v1/payments/:id/refund`). Uses `fetch`; no SDK.
- `fake`: same signature scheme with a secret derived from `SESSION_SECRET`. The web app serves a
  dev-only checkout page that signs the result; E2E tests sign webhooks with `fakeSign()`.

Pick with `PAYMENTS_PROVIDER` (`fake` default; `razorpay` needs `RAZORPAY_KEY_ID`,
`RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`). The provider never decides what an order costs:
the server creates the provider order for the checkout session's own total and compares amounts on
every callback.
