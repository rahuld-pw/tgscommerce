# @gk/pricing

Pure price engine: no I/O, no clock (`now` is always passed in), integer paise, GST in basis points, prices GST-inclusive. Every price shown or charged goes through here (SPEC §7, PLAN §E.3, DECISIONS D-045 to D-052).

- `priceKit` — kit price with optional components removed.
- `activeTier`, `lineOffers`, `displayPrice` — time-tiered offer campaigns (`[startsAt, endsAt)`), best single or combinable, per-order caps (applied by `quote`).
- `couponEligibility`, `couponMerchandiseDiscount` — coupon rules with typed error codes (`CouponErrorCode`).
- `shippingFee` — per-shipment fee from weight-step rules with free-above.
- `gstBreakup`, `isIntraState` — inclusive GST split into taxable + CGST/SGST or IGST.
- `apportion` — largest-remainder split that always sums exactly.
- `quote` — the whole order: offers → coupon (best of both when not stackable) → shipping → GST → totals.
- `fromIst`, `istDate`, `istDateTime`, `timeLeft`, `campaignCalendar`, `validateTiers` — IST helpers and admin previews.

Tests: `pnpm --filter @gk/pricing test` (tier fixture Jan 20% / Feb 15% / Mar 10% / none from April, 31 Jan 23:59:59 → 1 Feb 00:00 IST, leap day, caps, minimum order, stacking, kits, GST and random-cart invariants).
