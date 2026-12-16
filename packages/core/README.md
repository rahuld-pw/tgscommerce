# @gk/core

Server-only domain services: locations & serviceability, `resolveAvailability`, catalogue queries and search, catalogue/location admin, CSV import/export, pincode loader, inventory (Phase 3) and pricing (Phase 4). Later phases add checkout, orders and shipments.

## Inventory (`src/inventory`)

- `applyMoves(tx, moves, actor)` is the only code that changes `inventory_levels`: rows locked in (sku, location) order, conditional update keeping `on_hand ≥ reserved ≥ 0`, one append-only `inventory_movements` row per on-hand/reserved change.
- Operations (each checks the actor's role at the location, then runs on the service path with an audit row): `receiveStock`, `adjustStock` (correction/damage), `setReorderLevel`, transfers (`requestTransfer` → `approveTransfer` → `dispatchTransfer` → `receiveTransfer`, `cancelTransfer`), counts (`startCount`, `recordCounts`, `addCountItem`, `submitCount`, `decideCount`), `assembleKits`.
- Reservations for checkout (Phase 4) run inside the caller's transaction: `expandKitLines`, `reserveStock`, `releaseReservations`; `expireReservations` is the job. Call `stockChanged(skuIds)` after commit.
- Reads (`locationStock`, `listMovements`, `reorderReport`, `listTransfers`, `transferDetail`, `listCounts`, `countDetail`, `kitBuildOptions`, `inventorySummary`) run under the actor's RLS context. `reconcileInventory(db)` compares levels with the ledger.

## Pricing (`src/pricing`, `src/admin/pricing*.ts`)

- Loaders (`loadOfferCampaigns`, `loadShippingRules`, `loadOfferResolution`, `loadSkuPricing`, `findCoupon`) cache for 30 s; `pricingChanged()` drops them (admin pricing writes call it, catalogue writes drop SKU pricing).
- `offerPrices(db, skuIds, now)` gives shelf prices; listing cards, product SKUs and kit quotes carry an `offer` badge.
- `quoteCart(db, {lines, couponCode, userId, shipments, now})` prices a cart from ids and quantities only. `couponUsage` loads the facts coupon rules need.
- Admin: `saveCampaign` (tiers and scopes replaced as a whole), `setCampaignActive`, `saveCoupon`, `saveShippingRule` (permission `pricing.write`, audited); reads `adminCampaigns`, `adminCampaign`, `adminCoupons`, `adminCoupon`, `adminShippingRules`; `resolveScopeText` / `scopeText` for the scope textarea.

Fulfilment (`src/fulfilment/`): the shipment state machine (`machine.ts`) and `transition()`; store services (`startPacking`, `markPacked`, `verifyPickup`, `confirmPickupHandover`, `assignAgent`), delivery (`dispatchDelivery`, `recordOpenBox`, `completeDelivery`, `failDelivery`, `rescheduleDelivery`, `adminDeliveryFallback`), cancellations (`cancelOrder`, `cancelShipment`, `expirePickups`), returns (`requestReturn`, `decideReturn`, `markReturnPickedUp`, `receiveReturn`), refunds (`processRefund`, `retryRefunds`, `markManualRefundPaid`), `reallocateShipment`, and read models (`storeQueue`, `adminShipments`, `agentDrops`, `shipmentDetail`, `returnsQueue`, `refundsQueue`). Every service takes `FulfilmentDeps` and a `FulfilmentActor` and checks roles itself.

Couriers (`src/fulfilment/courier.ts`, Phase 7): `courierOptions`, `bookCourier`, `retryCourierPickup`, `courierLabel`, `markHandedToCourier`, `applyTracking`, `handleShippingWebhook`, `pollCourierTracking`, `decideNdr`, `setCourierStatus`, and the admin read model `courierQueue`. They need `FulfilmentDeps.shipping` (`createShipping()` from `@gk/shipping`). Provider calls run outside transactions (DECISIONS D-079).

Tests: `pnpm --filter @gk/core test` (needs Postgres; includes a parallel oversell test).
