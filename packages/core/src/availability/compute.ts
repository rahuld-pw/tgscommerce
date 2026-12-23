import type { CandidateLocation, ServiceContext } from '../locations/context';
import { addDaysIst } from '../time';
import { type PickupReadiness, pickupReadiness } from './pickup';

export interface AvailabilityItem {
  skuId: string;
  quantity?: number;
  /** Optional kit components the customer removed. */
  deselectedComponentIds?: readonly string[];
}

export interface PickupOption {
  locationId: string;
  code: string;
  name: string;
  schoolName: string | null;
  available: number;
  /** For a back-order (D-160): the expected date, after the restock lead time. */
  ready: PickupReadiness;
  /** Not enough stock here now: this option is a back-order (D-160). */
  backorder?: boolean;
}

export interface DeliveryOption {
  locationId: string;
  code: string;
  name: string;
  locationType: 'central_warehouse' | 'school_store';
  mode: 'own_delivery' | 'courier';
  etaMinDays: number;
  etaMaxDays: number;
  available: number;
  /** Not enough stock here now: ETAs include the restock lead time (D-160). */
  backorder?: boolean;
}

export type UnavailableReason =
  'unknown_pincode' | 'not_serviceable' | 'out_of_stock' | 'inactive' | 'invalid_configuration';

export interface ItemAvailability {
  skuId: string;
  quantity: number;
  serviceable: boolean;
  pickupLocations: PickupOption[];
  /** One option per fulfilling location, best first. */
  deliveryOptions: DeliveryOption[];
  bestDelivery: DeliveryOption | null;
  /** Largest quantity any single option could fulfil (for quantity pickers). */
  maxQuantity: number;
  /** Restock lead time when the SKU can be back-ordered, else null (D-160). */
  backorderDays: number | null;
  reason?: UnavailableReason;
}

export interface AvailabilityResult {
  pincode: string;
  known: boolean;
  city: string | null;
  state: string | null;
  items: ItemAvailability[];
}

/** What the loader provides about one SKU. */
export type SkuStockInfo =
  | {
      kind: 'standard';
      active: boolean;
      stock: ReadonlyMap<string, number>;
      /** Days to restock when sold out; absent = no back-orders (D-160). */
      backorderDays?: number;
    }
  | { kind: 'preassembled_kit'; active: boolean; stock: ReadonlyMap<string, number> }
  | {
      kind: 'virtual_kit';
      active: boolean;
      components: {
        componentSkuId: string;
        quantity: number;
        optional: boolean;
        active: boolean;
      }[];
    };

export interface ComputeInput {
  context: ServiceContext;
  items: AvailabilityItem[];
  skus: ReadonlyMap<string, SkuStockInfo>;
  /** Stock of kit components per location (componentSkuId → locationId → available). */
  componentStock: ReadonlyMap<string, ReadonlyMap<string, number>>;
  now: Date;
}

const MODE_RANK = { own_delivery: 0, courier: 1 } as const;
const TYPE_RANK = { central_warehouse: 0, school_store: 1 } as const;

/** Sort: fastest first (max ETA, then min ETA), then own delivery, then central stock, then code. */
export function compareDelivery(a: DeliveryOption, b: DeliveryOption): number {
  return (
    a.etaMaxDays - b.etaMaxDays ||
    a.etaMinDays - b.etaMinDays ||
    MODE_RANK[a.mode] - MODE_RANK[b.mode] ||
    TYPE_RANK[a.locationType] - TYPE_RANK[b.locationType] ||
    a.code.localeCompare(b.code)
  );
}

/** Units of a SKU available at a location (virtual kits: min over selected components). */
export function availableAt(
  info: SkuStockInfo,
  locationId: string,
  deselected: ReadonlySet<string>,
  componentStock: ComputeInput['componentStock'],
): number {
  if (info.kind !== 'virtual_kit') return Math.max(0, info.stock.get(locationId) ?? 0);
  let units = Number.POSITIVE_INFINITY;
  for (const c of info.components) {
    if (deselected.has(c.componentSkuId)) continue;
    if (!c.active) return 0;
    const have = componentStock.get(c.componentSkuId)?.get(locationId) ?? 0;
    units = Math.min(units, Math.floor(Math.max(0, have) / c.quantity));
  }
  return Number.isFinite(units) ? units : 0;
}

/** Most units one cart line may back-order (quantity pickers). */
export const BACKORDER_MAX_QTY = 50;

function optionsFor(
  candidate: CandidateLocation,
  available: number,
  qty: number,
  now: Date,
  backorderDays: number | null,
) {
  const backorder = available < qty;
  const offered = !backorder || backorderDays !== null;
  const pickup: PickupOption | null =
    candidate.pickup && offered
      ? (() => {
          const base = pickupReadiness(candidate.pickupHours, now);
          if (!base) return null;
          const ready: PickupReadiness = backorder
            ? { when: 'later', date: addDaysIst(base.date, backorderDays!) }
            : base;
          return {
            locationId: candidate.locationId,
            code: candidate.code,
            name: candidate.name,
            schoolName: candidate.schoolName,
            available,
            ready,
            ...(backorder ? { backorder: true } : {}),
          };
        })()
      : null;

  let delivery: DeliveryOption | null = null;
  if (offered) {
    const mode = candidate.ownDelivery ? 'own_delivery' : candidate.courier ? 'courier' : null;
    const eta = candidate.ownDelivery ?? candidate.courier;
    if (mode && eta) {
      delivery = {
        locationId: candidate.locationId,
        code: candidate.code,
        name: candidate.name,
        locationType: candidate.type,
        mode,
        etaMinDays: eta.etaMinDays + (backorder ? backorderDays! : 0),
        etaMaxDays: eta.etaMaxDays + (backorder ? backorderDays! : 0),
        available,
        ...(backorder ? { backorder: true } : {}),
      };
    }
  }
  return { pickup, delivery };
}

/**
 * The pure heart of resolveAvailability (SPEC §4): given the serviceability context and stock,
 * decide pickup locations and delivery options for every item. No I/O, no clock.
 */
export function computeAvailability(input: ComputeInput): AvailabilityResult {
  const { context, now } = input;
  const base = {
    pincode: context.pincode,
    known: context.known,
    city: context.info?.city ?? null,
    state: context.info?.state ?? null,
  };

  const items = input.items.map<ItemAvailability>((item) => {
    const quantity = Math.max(1, Math.floor(item.quantity ?? 1));
    const empty = (reason: UnavailableReason): ItemAvailability => ({
      skuId: item.skuId,
      quantity,
      serviceable: false,
      pickupLocations: [],
      deliveryOptions: [],
      bestDelivery: null,
      maxQuantity: 0,
      backorderDays: null,
      reason,
    });

    if (!context.known) return empty('unknown_pincode');
    const info = input.skus.get(item.skuId);
    if (!info || !info.active) return empty('inactive');

    const deselected = new Set(item.deselectedComponentIds ?? []);
    if (deselected.size > 0) {
      if (info.kind !== 'virtual_kit') return empty('invalid_configuration');
      const byId = new Map(info.components.map((c) => [c.componentSkuId, c]));
      for (const id of deselected)
        if (!byId.get(id)?.optional) return empty('invalid_configuration');
      if (info.components.every((c) => deselected.has(c.componentSkuId)))
        return empty('invalid_configuration');
    }
    if (context.candidates.length === 0) return empty('not_serviceable');

    const backorderDays = (info.kind === 'standard' && info.backorderDays) || null;
    const pickupLocations: PickupOption[] = [];
    const deliveryOptions: DeliveryOption[] = [];
    let maxQuantity = 0;
    for (const candidate of context.candidates) {
      const available = availableAt(info, candidate.locationId, deselected, input.componentStock);
      const { pickup, delivery } = optionsFor(candidate, available, quantity, now, backorderDays);
      if (pickup) pickupLocations.push(pickup);
      if (delivery) deliveryOptions.push(delivery);
      if (pickup || delivery || candidate.pickup || candidate.ownDelivery || candidate.courier)
        maxQuantity = Math.max(
          maxQuantity,
          backorderDays !== null && (pickup || delivery) ? BACKORDER_MAX_QTY : available,
        );
    }
    pickupLocations.sort(
      (a, b) => a.ready.date.localeCompare(b.ready.date) || a.code.localeCompare(b.code),
    );
    deliveryOptions.sort(compareDelivery);

    const serviceable = pickupLocations.length > 0 || deliveryOptions.length > 0;
    return {
      skuId: item.skuId,
      quantity,
      serviceable,
      pickupLocations,
      deliveryOptions,
      bestDelivery: deliveryOptions[0] ?? null,
      maxQuantity,
      backorderDays,
      ...(serviceable ? {} : { reason: 'out_of_stock' as const }),
    };
  });

  return { ...base, items };
}

/** Card badge: "Pickup today at <School>" beats "Delivery in X–Y days" (SPEC §4). */
export type AvailabilityBadge =
  | { kind: 'pickup'; when: PickupReadiness['when']; date: string; locationName: string }
  | { kind: 'delivery'; etaMinDays: number; etaMaxDays: number };

export function badgeFor(items: ItemAvailability[]): AvailabilityBadge | null {
  const pickups = items
    .flatMap((i) => i.pickupLocations)
    .sort((a, b) => a.ready.date.localeCompare(b.ready.date));
  const p = pickups[0];
  if (p)
    return {
      kind: 'pickup',
      when: p.ready.when,
      date: p.ready.date,
      locationName: p.schoolName ?? p.name,
    };
  const d = items
    .map((i) => i.bestDelivery)
    .filter((x): x is DeliveryOption => !!x)
    .sort(compareDelivery)[0];
  return d ? { kind: 'delivery', etaMinDays: d.etaMinDays, etaMaxDays: d.etaMaxDays } : null;
}
