# @gk/shipping

Courier providers behind one `ShippingProvider` interface (SPEC §9.4): `checkServiceability`, `getRates`, `createShipment`, `generateLabel` (PDF bytes), `schedulePickup`, `track`, `cancel`, optional `ndrAction`, `verifyWebhook`, `parseWebhook`.

| Provider     | Notes                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shiprocket` | Email/password login (token cached 9 days, re-login on 401). Webhooks: `x-api-key` header = `SHIPROCKET_WEBHOOK_TOKEN`.                              |
| `delhivery`  | `Authorization: Token …`. Push updates: `Authorization` header = `DELHIVERY_WEBHOOK_TOKEN`. `DELHIVERY_BASE_URL` switches staging / production.      |
| `manual`     | Staff type the AWB, courier and tracking URL; no label or feed. Always available.                                                                    |
| `fake`       | Dev/CI: instant AWB, a simple PDF label, tracking only via simulated Shiprocket-shaped webhooks (`fakeScanBody`, token `fakeShippingToken(secret)`). |

`createShipping(env)` builds the list from `SHIPPING_PROVIDERS` (comma list, first = default; e.g. `shiprocket,delhivery`), manual last.

Status maps (`mapShiprocketStatus`, `mapDelhiveryStatus`) turn provider statuses into our courier states; unknown statuses map to `null` (kept on the timeline, no transition). Every tracking event carries a `dedupeKey`, so the same scan from a webhook and a poll is stored once.

Tests: `pnpm --filter @gk/shipping test` (fetch is mocked; no network).
