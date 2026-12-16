import { createHash } from 'node:crypto';
import { type Executor, schema, sql } from '@gk/db';
import { uuidArray } from '../sql';
import { TtlCache } from '../cache';
import { getServiceContext } from '../locations/context';
import { type AvailabilityItem, type AvailabilityResult, computeAvailability } from './compute';
import { loadSkuStock, STOCK_TTL_MS } from './load';

export * from './compute';
export { pickupReadiness, PICKUP_PREP_MINUTES, type PickupReadiness } from './pickup';
export { invalidateStock, invalidateCatalogMeta } from './load';

export interface ResolveOptions {
  /** Bypass caches (use for cart revalidation and checkout). */
  fresh?: boolean;
  now?: Date;
}

/**
 * THE availability function (SPEC §4): for each item and a user pincode, which stores offer
 * pickup and which locations can deliver (own delivery or courier) with ETAs. Used by catalogue
 * listings, product pages, cart and checkout. Server-side only; cached briefly.
 */
export async function resolveAvailability(
  db: Executor,
  items: AvailabilityItem[],
  pincode: string,
  opts: ResolveOptions = {},
): Promise<AvailabilityResult> {
  const context = await getServiceContext(db, pincode, { fresh: opts.fresh });
  if (!context.known || items.length === 0) {
    return computeAvailability({
      context,
      items,
      skus: new Map(),
      componentStock: new Map(),
      now: opts.now ?? new Date(),
    });
  }
  const { skus, componentStock } = await loadSkuStock(
    db,
    items.map((i) => i.skuId),
    { fresh: opts.fresh },
  );
  return computeAvailability({ context, items, skus, componentStock, now: opts.now ?? new Date() });
}

export interface SkuModes {
  pickup: boolean;
  delivery: boolean;
}

const serviceableCache = new TtlCache<string, ReadonlyMap<string, SkuModes>>(STOCK_TTL_MS, 5_000);

export function invalidateServiceable(): void {
  serviceableCache.clear();
}

/**
 * Every active SKU that can reach this pincode (qty 1), with the modes on offer. Built by running
 * resolveAvailability over all candidate SKUs, so listings can never disagree with product pages.
 */
export async function serviceableSkus(
  db: Executor,
  pincode: string,
  opts: ResolveOptions = {},
): Promise<ReadonlyMap<string, SkuModes>> {
  const context = await getServiceContext(db, pincode, { fresh: opts.fresh });
  // The answer depends only on the candidate locations (modes, ETAs, hours), stock and the time
  // of day, not on the pincode itself: pincodes served the same way share one entry (D-100).
  const minute = Math.floor((opts.now ?? new Date()).getTime() / 60_000);
  const key = `${minute}:${createHash('sha1').update(JSON.stringify(context.candidates)).digest('base64')}`;
  if (!opts.fresh) {
    const hit = serviceableCache.get(key);
    if (hit) return hit;
  }
  const result = new Map<string, SkuModes>();
  if (context.known && context.candidates.length > 0) {
    const locationIds = context.candidates.map((c) => c.locationId);
    const rows = (await db.execute<{ id: string }>(sql`
      select distinct l.sku_id as id from ${schema.inventoryLevels} l
      where l.location_id = any(${uuidArray(locationIds)}) and l.on_hand - l.reserved > 0
      union
      select k.sku_id as id from ${schema.kits} k where k.stock_mode = 'virtual'`)) as unknown as {
      id: string;
    }[];
    const availability = await resolveAvailability(
      db,
      rows.map((r) => ({ skuId: r.id })),
      pincode,
      opts,
    );
    for (const item of availability.items) {
      if (item.serviceable)
        result.set(item.skuId, {
          pickup: item.pickupLocations.length > 0,
          delivery: item.deliveryOptions.length > 0,
        });
    }
  }
  serviceableCache.set(key, result);
  return result;
}
