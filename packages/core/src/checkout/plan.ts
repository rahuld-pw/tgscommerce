import type { Executor } from '@gk/db';
import { type ItemAvailability, resolveAvailability } from '../availability';
import { getServiceContext } from '../locations/context';
import { isNonNegativeInt, readSetting } from '../settings';
import { type AllocationPlan, type AllocLine, allocate, type DeliveryLocation } from './allocate';

export interface PlanItem {
  id: string;
  skuId: string;
  quantity: number;
  fulfilment: 'pickup' | 'delivery';
  pickupLocationId: string | null;
  deselectedComponentIds: readonly string[];
  openBox: boolean | null;
}

export interface CartPlan {
  pincode: string;
  known: boolean;
  city: string | null;
  state: string | null;
  /** Per cart item, availability for one unit (so partial stock is visible). */
  availability: Map<string, ItemAvailability>;
  plan: AllocationPlan;
}

/**
 * Availability (fresh, no caches) + allocation for a cart's lines at a pincode. Shared by the cart
 * view (to show shipments and delivery fees) and checkout (which then reserves the plan).
 */
export async function planCart(
  db: Executor,
  items: readonly PlanItem[],
  opts: {
    pincode: string;
    shipTogether: boolean;
    now: Date;
    unitValue: (item: PlanItem) => number;
  },
): Promise<CartPlan> {
  const [result, context, transferDays] = await Promise.all([
    resolveAvailability(
      db,
      items.map((i) => ({
        skuId: i.skuId,
        quantity: 1,
        deselectedComponentIds: i.deselectedComponentIds,
      })),
      opts.pincode,
      { fresh: true, now: opts.now },
    ),
    getServiceContext(db, opts.pincode, { fresh: true }),
    readSetting(db, 'consolidation_transfer_days', 2, isNonNegativeInt),
  ]);
  const availability = new Map(items.map((i, n) => [i.id, result.items[n]!]));
  const deliveryLocations: DeliveryLocation[] = [];
  for (const c of context.candidates) {
    const mode = c.ownDelivery ? 'own_delivery' : c.courier ? 'courier' : null;
    const eta = c.ownDelivery ?? c.courier;
    if (!mode || !eta) continue;
    deliveryLocations.push({
      locationId: c.locationId,
      code: c.code,
      name: c.name,
      locationType: c.type,
      mode,
      etaMinDays: eta.etaMinDays,
      etaMaxDays: eta.etaMaxDays,
    });
  }
  const names = new Map(context.candidates.map((c) => [c.locationId, c.schoolName ?? c.name]));
  const lines: AllocLine[] = items.map((i) => {
    const a = availability.get(i.id)!;
    const available = new Map<string, number>();
    for (const d of a.deliveryOptions) available.set(d.locationId, d.available);
    for (const p of a.pickupLocations) available.set(p.locationId, p.available);
    return {
      lineId: i.id,
      skuId: i.skuId,
      stockKey: `${i.skuId}|${[...i.deselectedComponentIds].sort().join(',')}`,
      quantity: i.quantity,
      fulfilment: i.fulfilment,
      pickupLocationId: i.pickupLocationId,
      available,
      pickup: new Map(
        a.pickupLocations.map((p) => [
          p.locationId,
          { readyDate: p.ready.date, ...(p.backorder ? { backorder: true } : {}) },
        ]),
      ),
      unitValuePaise: opts.unitValue(i),
      openBox: i.openBox === true,
      backorderDays: a.backorderDays,
    };
  });
  const plan = allocate({
    lines,
    deliveryLocations,
    shipTogether: opts.shipTogether,
    transferDays,
  });
  for (const s of plan.shipments)
    if (!s.locationName) s.locationName = names.get(s.locationId) ?? '';
  return {
    pincode: result.pincode,
    known: result.known,
    city: result.city,
    state: result.state,
    availability,
    plan,
  };
}
