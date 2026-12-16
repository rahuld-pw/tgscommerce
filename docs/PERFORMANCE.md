# Performance review — Gurukulam Store

Phase 10 review (2026-12-16). Re-run before launch and whenever the catalogue grows past about 10× the volume below.

## Scale test

A copy of the seeded database, scaled up with synthetic rows:

- 4,797 products and 14,335 SKUs
- 57,317 inventory levels (every SKU at every location)
- 229,554 ledger rows

The timings are for one Node process on the dev container against local Postgres 16. Warm means after the first call; the in-process caches are 60 s for stock and 5 min for pincode context.

| Path                                                         | Before             | After                               |
| ------------------------------------------------------------ | ------------------ | ----------------------------------- |
| Listing, no pincode, page 1                                  | 12 ms              | 12 ms                               |
| Listing with pincode (warm)                                  | 33 ms              | 33 ms                               |
| Listing with pincode, cold (`serviceableSkus` over 14k SKUs) | 210 ms per pincode | 210 ms per **service area** (D-100) |
| Search "notebook" / typo "mathmatics"                        | 43 / 25 ms         | same                                |
| Store movement history (location filter)                     | 3 ms               | 3 ms, now by index                  |
| Stock valuation report                                       | 18 ms              | same                                |
| Dead stock report (90 days)                                  | 450 ms             | same (accepted, below)              |
| Sales report (30 days), dashboard                            | 2 ms, 1 ms         | same                                |

### What changed

- **Indexes** (migration `0016_perf_indexes`):
  - These foreign keys are used in lookups but had no index: `shipment_items.order_item_id`, `return_items.order_item_id`, `order_items.sku_id`, `refunds.shipment_id`, `returns.shipment_id`, `shipments.consolidation_transfer_id` (partial), `orders.coupon_id` (partial).
  - Report ranges filter on `orders.placed_at`.
  - The store movements list filters on `inventory_movements (location_id, id)`.
  - The retention job uses `webhook_events.received_at` and `verification_attempts.created_at`.
  - The remaining unindexed foreign keys point at actors (`*_by`, `actor_id`) or small tables. Nothing filters on them, so they stay unindexed to keep writes cheap.
- **Serviceable SKU cache (D-100).** The cache key is now the candidate set (locations, modes, ETAs, pickup hours) rather than the pincode, so every pincode in a service area shares one entry. Each process pays the cold cost once per area per minute, not once per pincode.
- **Images (D-100).** Catalogue images go through `next/image` (`ProductImage`):
  - It serves AVIF/WebP at the displayed size. A 1600 px PNG of 38 KB became a 332-byte AVIF at 640 px.
  - Optimised images are cached for 31 days; keys are unique per upload.
  - `localPatterns` limits the optimizer to `/api/v1/media/**`. `remotePatterns` allows the Supabase public bucket only. Proof photos and other paths get 400.
  - `IMAGE_OPTIMIZATION=off` at build time serves originals instead, for when the host's optimizer quota matters (Vercel Hobby) or a CDN already resizes.
- **Accessibility fixes from Lighthouse:**
  - `brand-600` is now `#b45309` (5.0:1 with white text) and `ink-500` is `#6f6863` (5.0:1 on `ink-100`).
  - The listing's result count is an `h2`, so headings no longer jump from h1 to h3.
  - Added `app/icon.svg`, so browsers stop requesting `/favicon.ico` and getting a 404.

### Accepted

- **Dead stock (450 ms).** It is an on-demand admin report. A covering index brought it to 275 ms but adds write cost to the busiest table (the ledger), so it was not kept. If it becomes a problem, move it to a nightly snapshot.
- **Availability compute** is linear in SKUs (≈13 µs per SKU). At 100k SKUs a cold listing would take about 1.5 s per service area per minute. At that size, precompute serviceable SKUs per service area in a job.

## Lighthouse budget (listing page, mobile, simulated 4G)

Run `pnpm --filter @gk/web lighthouse <baseUrl> [paths…]` against a production build (`CHROME_PATH` must point to Chrome). It fails when any budget is missed.

| Metric         | Budget    | `/c/books` (2026-12-16) |
| -------------- | --------- | ----------------------- |
| Performance    | ≥ 90      | 98                      |
| Accessibility  | ≥ 95      | 100                     |
| Best practices | ≥ 95      | 100                     |
| LCP            | ≤ 2.5 s   | 2.3 s                   |
| TBT            | ≤ 200 ms  | 57 ms                   |
| CLS            | ≤ 0.1     | 0                       |
| Script         | ≤ 250 KiB | 177 KiB                 |
| Total          | ≤ 600 KiB | 226 KiB                 |

Settings: 150 ms RTT, 1.6 Mbps down, 4× CPU slowdown (Lighthouse's default mobile profile). Home scored 100 for performance. Search scored 99; its SEO score is 60 because search results are `noindex` on purpose.

Remaining Lighthouse notes are framework-level and accepted:

- About 30 KiB of unused JS and 13 KiB of legacy polyfills.
- No back/forward cache, because personalised pages send `Cache-Control: no-store`.

## Caching summary

| Layer            | What                                                         | TTL / invalidation                                                         |
| ---------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------- |
| In-process       | Stock levels, SKU metadata                                   | 60 s; dropped by `stockChanged()` / `invalidateCatalogMeta()` after commit |
| In-process       | Pincode context (candidate locations)                        | 5 min                                                                      |
| In-process       | Serviceable SKUs per service area                            | 60 s, per minute of the day                                                |
| In-process       | Pricing config                                               | 30 s; `pricingChanged()`                                                   |
| CDN              | Location-dependent API responses with the pincode in the URL | `s-maxage` (D-030)                                                         |
| Next image cache | Optimised images                                             | 31 days (keys immutable)                                                   |

The in-process caches are per instance, so with several web instances a change can take up to the TTL to show on the others. Stock is still checked inside the checkout transaction, so a stale cache can never oversell (rule 2).
