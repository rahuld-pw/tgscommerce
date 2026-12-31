import { type Database, type Executor, schema, sql } from '@gk/db';
import { PricingError } from '@gk/pricing';
import type { ItemAvailability } from '../availability';
import type { AllocationPlan, AllocProblemCode, PlanShipment } from '../checkout/allocate';
import { planCart } from '../checkout/plan';
import { type CartQuote, quoteCart, type QuoteShipmentRequest } from '../pricing/quote';
import { uuidArray } from '../sql';
import { type Cart, type CartItem, cartItems, type CartOwner, findCart } from './index';

export type CartLineProblem =
  'inactive' | 'choose_location' | 'unknown_pincode' | AllocProblemCode | 'invalid_configuration';

export interface CartLineView {
  id: string;
  skuId: string;
  skuCode: string;
  productName: string;
  productSlug: string;
  title: string;
  imageKey: string | null;
  isKit: boolean;
  quantity: number;
  fulfilment: 'pickup' | 'delivery';
  pickupLocationId: string | null;
  deselectedComponentIds: string[];
  openBox: boolean | null;
  /** The product asks for a name / note (D-130), and what the shopper typed. */
  personalised: boolean;
  personalisation: string | null;
  /** What one unit costs now (after any live offer); null if the item can't be priced. */
  unitPricePaise: number | null;
  unitMrpPaise: number | null;
  offerLabel: string | null;
  /** Set when the price changed since the customer last saw it. */
  priceChange: { fromPaise: number; toPaise: number } | null;
  /** Availability for one unit at the cart's pincode (null when no pincode is set). */
  availability: ItemAvailability | null;
  problem: CartLineProblem | null;
  /** The most that can be ordered for this line now. */
  maxQuantity: number | null;
}

export interface CartView {
  id: string | null;
  pincode: string | null;
  city: string | null;
  state: string | null;
  shipTogether: boolean;
  couponCode: string | null;
  lines: CartLineView[];
  itemCount: number;
  /** Shipments the order would be split into (only lines without problems). */
  shipments: PlanShipment[];
  /** Where the pickup shipments are collected: address and phone of each store. */
  pickupStores: PickupStore[];
  plan: AllocationPlan | null;
  /** Price of the lines that can be ordered, with delivery fees and the coupon. */
  quote: CartQuote | null;
  /** True when every line can be ordered as it stands. */
  ready: boolean;
  /**
   * The other way to get the cart (D-125): `toDelivery` when some lines are store pickups that
   * could be delivered, `toPickup` when some delivery lines are in stock at a city store. Each
   * gives how many lines would move and the delivery fees the whole cart would then cost.
   */
  switchOptions: {
    toDelivery: SwitchOption | null;
    toPickup: SwitchOption | null;
  };
  /** How far the nearest paid delivery is from free delivery (D-153); null when none applies. */
  freeDelivery: FreeDeliveryHint | null;
}

export interface FreeDeliveryHint {
  /** Goods value at which that delivery becomes free. */
  thresholdPaise: number;
  /** Goods value of that delivery now. */
  merchandisePaise: number;
  remainingPaise: number;
  /** The fee that would be saved. */
  feePaise: number;
}

/**
 * The delivery shipment closest to its free-delivery threshold (D-153). The quote's shipments carry
 * the threshold only while a fee is still charged, so pickups, free deliveries and coupon-waived
 * fees never show a bar.
 */
export function freeDeliveryHint(quote: CartQuote | null): FreeDeliveryHint | null {
  let best: FreeDeliveryHint | null = null;
  for (const s of quote?.shipments ?? []) {
    if (s.mode === 'pickup' || s.freeAbovePaise === null || s.chargedPaise <= 0) continue;
    const remainingPaise = Math.max(0, s.freeAbovePaise - s.merchandisePaise);
    if (!best || remainingPaise < best.remainingPaise)
      best = {
        thresholdPaise: s.freeAbovePaise,
        merchandisePaise: s.merchandisePaise,
        remainingPaise,
        feePaise: s.chargedPaise,
      };
  }
  return best;
}

export interface SwitchOption {
  lines: number;
  /** Delivery fees for the cart after the switch (0 = nothing left to deliver). */
  shippingPaise: number;
}

export interface PickupStore {
  locationId: string;
  name: string;
  addressLine: string;
  city: string;
  pincode: string;
  phone: string | null;
}

/** Address details of the stores the pickup shipments go to (locations are public). */
async function pickupStoresFor(db: Executor, shipments: PlanShipment[]): Promise<PickupStore[]> {
  const ids = [...new Set(shipments.filter((s) => s.mode === 'pickup').map((s) => s.locationId))];
  if (ids.length === 0) return [];
  return (await db.execute(sql`
    select id as "locationId", name, address_line as "addressLine", city, pincode, phone
    from ${schema.locations} where id = any(${uuidArray(ids)})
    order by name`)) as unknown as PickupStore[];
}

type SkuRow = {
  id: string;
  sku_code: string;
  title: string;
  product_name: string;
  slug: string;
  image_key: string | null;
  is_kit: boolean;
  active: boolean;
  personalised: boolean;
};

async function skuRows(db: Executor, ids: string[]): Promise<Map<string, SkuRow>> {
  if (!ids.length) return new Map();
  const rows = (await db.execute(sql`
    select s.id, s.sku_code, s.title, p.name as product_name, p.slug,
      (select storage_key from ${schema.productImages} i where i.product_id = p.id order by i.sort limit 1) as image_key,
      exists (select 1 from ${schema.kits} k where k.sku_id = s.id) as is_kit,
      (s.active and p.status = 'active' and not (p.kit_only and p.type = 'standard')) as active,
      p.personalised
    from ${schema.skus} s join ${schema.products} p on p.id = s.product_id
    where s.id = any(${uuidArray(ids)})`)) as unknown as SkuRow[];
  return new Map(rows.map((r) => [r.id, r]));
}

const emptyView = (cart: Cart | null): CartView => ({
  id: cart?.id ?? null,
  pincode: cart?.pincode ?? null,
  city: cart?.city ?? null,
  state: null,
  shipTogether: cart?.shipTogether ?? false,
  couponCode: cart?.couponCode ?? null,
  lines: [],
  itemCount: 0,
  shipments: [],
  pickupStores: [],
  plan: null,
  quote: null,
  ready: false,
  switchOptions: { toDelivery: null, toPickup: null },
  freeDelivery: null,
});

/** Shipments of a plan as quote requests (delivery taxed by the address state). */
export function quoteShipments(
  plan: AllocationPlan,
  deliveryState: string | null,
): QuoteShipmentRequest[] {
  return plan.shipments.map((s) => ({
    key: s.key,
    mode: s.mode,
    sellerLocationId: s.locationId,
    placeOfSupplyState: s.mode === 'pickup' ? null : deliveryState,
    ...(s.backorder ? { noFee: true } : {}),
  }));
}

/**
 * Most units a line can hold (D-207): a pickup line is held to its store's shelf, unless the
 * item can be back-ordered; delivery may draw on every store that delivers here.
 */
function lineMax(
  i: { fulfilment: 'pickup' | 'delivery'; pickupLocationId: string | null },
  a: ItemAvailability | null,
): number | null {
  if (!a) return null;
  if (a.backorderDays !== null) return a.maxQuantity;
  if (i.fulfilment === 'delivery') {
    const total = a.deliveryOptions.reduce((n, d) => n + d.available, 0);
    return total || a.maxQuantity;
  }
  const store = a.pickupLocations.find((x) => x.locationId === i.pickupLocationId);
  return store ? store.available : a.maxQuantity;
}

/**
 * The cart as the customer should see it now: current prices (with a "price updated" note),
 * availability at the pincode, problems per line, the shipment split and a full quote.
 * Revalidates on every call (fresh stock) and stores the result on the lines
 * (`unserviceable`, `last_seen_price_paise`), so the next view only reports new changes.
 */
export async function viewCart(
  db: Database,
  owner: CartOwner,
  opts: { pincode?: string | null; userId?: string | null; now?: Date } = {},
): Promise<CartView> {
  const now = opts.now ?? new Date();
  const cart = await findCart(db, owner);
  if (!cart) return emptyView(null);
  const items = await cartItems(db, cart.id);
  const pincode = opts.pincode ?? cart.pincode;
  if (pincode && pincode !== cart.pincode) {
    await db
      .update(schema.carts)
      .set({ pincode, updatedAt: sql`now()` })
      .where(sql`${schema.carts.id} = ${cart.id}`);
  }
  if (!items.length) return { ...emptyView(cart), pincode };

  const skus = await skuRows(db, [...new Set(items.map((i) => i.skuId))]);
  const priceable = items.filter((i) => skus.get(i.skuId)?.active);
  const shelf = priceable.length
    ? await quoteCart(db, {
        lines: priceable.map((i) => ({
          lineId: i.id,
          skuId: i.skuId,
          quantity: i.quantity,
          deselectedComponentIds: i.deselectedComponentIds,
        })),
        now,
      }).catch(() => null)
    : null;
  const unit = new Map<string, { price: number; mrp: number; label: string | null }>();
  for (const l of shelf?.lines ?? []) {
    unit.set(l.lineId, {
      price: Math.round((l.grossPaise - l.offerDiscountPaise) / l.quantity),
      mrp: l.unitMrpPaise,
      label: l.offers[0]?.label ?? null,
    });
  }

  let planned: Awaited<ReturnType<typeof planCart>> | null = null;
  if (pincode) {
    planned = await planCart(db, priceable, {
      pincode,
      shipTogether: cart.shipTogether,
      now,
      unitValue: (i) => unit.get(i.id)?.price ?? 0,
    });
  }
  const problems = new Map(planned?.plan.problems.map((p) => [p.lineId, p]) ?? []);

  const lines: CartLineView[] = items.map((i) => {
    const s = skus.get(i.skuId);
    const u = unit.get(i.id);
    const a = planned?.availability.get(i.id) ?? null;
    let problem: CartLineProblem | null;
    if (!s?.active) problem = 'inactive';
    else if (!pincode) problem = 'choose_location';
    else if (planned && !planned.known) problem = 'unknown_pincode';
    else if (a?.reason === 'invalid_configuration') problem = 'invalid_configuration';
    else problem = problems.get(i.id)?.code ?? null;
    const p = problems.get(i.id);
    return {
      id: i.id,
      skuId: i.skuId,
      skuCode: s?.sku_code ?? '',
      productName: s?.product_name ?? '',
      productSlug: s?.slug ?? '',
      title: s?.title ?? '',
      imageKey: s?.image_key ?? null,
      isKit: s?.is_kit ?? false,
      quantity: i.quantity,
      fulfilment: i.fulfilment,
      pickupLocationId: i.pickupLocationId,
      deselectedComponentIds: i.deselectedComponentIds,
      openBox: i.openBox,
      personalised: s?.personalised ?? false,
      personalisation: i.personalisation ?? null,
      unitPricePaise: u?.price ?? null,
      unitMrpPaise: u?.mrp ?? null,
      offerLabel: u?.label ?? null,
      priceChange:
        u && i.lastSeenPricePaise != null && i.lastSeenPricePaise !== u.price
          ? { fromPaise: i.lastSeenPricePaise, toPaise: u.price }
          : null,
      availability: a,
      problem,
      maxQuantity: p ? p.maxQuantity : lineMax(i, a),
    };
  });

  // The quote covers the lines that can be ordered, split into the planned shipments.
  let summary: CartQuote | null = null;
  const plan = planned?.plan ?? null;
  let okIds = new Set(lines.filter((l) => !l.problem).map((l) => l.id));
  const quoteOf = (p: NonNullable<typeof planned>, ids: Set<string>) => {
    const parts = p.plan.parts.filter((x) => ids.has(x.lineId));
    const used = new Set(parts.map((x) => x.shipmentKey));
    const byId = new Map(items.map((i) => [i.id, i]));
    return quoteCart(db, {
      lines: parts.map((x, n) => ({
        lineId: `${x.lineId}#${n}`,
        skuId: x.skuId,
        quantity: x.quantity,
        deselectedComponentIds: byId.get(x.lineId)!.deselectedComponentIds,
        shipmentKey: x.shipmentKey,
      })),
      couponCode: cart.couponCode,
      userId: opts.userId ?? null,
      shipments: quoteShipments(
        { ...p.plan, shipments: p.plan.shipments.filter((x) => used.has(x.key)) },
        p.state,
      ),
      now,
    });
  };
  if (planned && plan && okIds.size) {
    try {
      summary = await quoteOf(planned, okIds);
    } catch (e) {
      // No delivery fee rule covers a shipment (e.g. none set up yet): those lines cannot be
      // delivered, so say so on the lines instead of failing the whole cart.
      if (!(e instanceof PricingError) || e.code !== 'no_shipping_rule') throw e;
      const delivered = new Set(
        plan.shipments.filter((x) => x.mode !== 'pickup' && !x.backorder).map((x) => x.key),
      );
      const blocked = new Set(
        plan.parts.filter((x) => delivered.has(x.shipmentKey)).map((x) => x.lineId),
      );
      for (const l of lines) if (blocked.has(l.id) && !l.problem) l.problem = 'not_deliverable';
      okIds = new Set(lines.filter((l) => !l.problem).map((l) => l.id));
      summary = okIds.size ? await quoteOf(planned, okIds).catch(() => null) : null;
    }
  }

  // What the other choice would cost (D-125): re-plan with the movable lines switched.
  const switchOptions: CartView['switchOptions'] = { toDelivery: null, toPickup: null };
  if (planned && pincode && summary) {
    const okLines = lines.filter((l) => !l.problem);
    const whatIf = async (moves: Map<string, string | null>, to: 'pickup' | 'delivery') => {
      const changed = priceable.map((i) =>
        moves.has(i.id)
          ? { ...i, fulfilment: to, pickupLocationId: to === 'pickup' ? moves.get(i.id)! : null }
          : i,
      );
      const p = await planCart(db, changed, {
        pincode,
        shipTogether: cart.shipTogether,
        now,
        unitValue: (i) => unit.get(i.id)?.price ?? 0,
      });
      if (p.plan.problems.some((x) => okIds.has(x.lineId))) return null;
      const q = await quoteOf(p, okIds).catch(() => null);
      return q ? { lines: moves.size, shippingPaise: q.totals.shippingPaise } : null;
    };
    const toDelivery = new Map<string, string | null>();
    const toPickup = new Map<string, string | null>();
    for (const l of okLines) {
      const a = l.availability;
      if (!a) continue;
      if (l.fulfilment === 'pickup' && a.deliveryOptions.length) toDelivery.set(l.id, null);
      if (l.fulfilment === 'delivery') {
        const store = a.pickupLocations.find((x) => x.available >= l.quantity);
        if (store) toPickup.set(l.id, store.locationId);
      }
    }
    if (toDelivery.size) switchOptions.toDelivery = await whatIf(toDelivery, 'delivery');
    if (toPickup.size) switchOptions.toPickup = await whatIf(toPickup, 'pickup');
  }

  await remember(db, items, lines);

  const okShipmentKeys = new Set(
    plan?.parts.filter((p) => okIds.has(p.lineId)).map((p) => p.shipmentKey) ?? [],
  );
  const shipments = plan?.shipments.filter((s) => okShipmentKeys.has(s.key)) ?? [];
  return {
    id: cart.id,
    pincode,
    city: planned?.city ?? cart.city,
    state: planned?.state ?? null,
    shipTogether: cart.shipTogether,
    couponCode: cart.couponCode,
    lines,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    shipments,
    pickupStores: await pickupStoresFor(db, shipments),
    plan,
    quote: summary,
    ready: lines.length > 0 && lines.every((l) => !l.problem),
    switchOptions,
    freeDelivery: freeDeliveryHint(summary),
  };
}

/** Store what the customer has now seen: current price and serviceability per line. */
async function remember(db: Executor, items: CartItem[], lines: CartLineView[]) {
  const byId = new Map(lines.map((l) => [l.id, l]));
  for (const i of items) {
    const l = byId.get(i.id)!;
    const unserviceable = !!l.problem && l.problem !== 'choose_location';
    const seen = l.unitPricePaise ?? i.lastSeenPricePaise;
    if (unserviceable === i.unserviceable && seen === i.lastSeenPricePaise) continue;
    await db
      .update(schema.cartItems)
      .set({ unserviceable, lastSeenPricePaise: seen })
      .where(sql`${schema.cartItems.id} = ${i.id}`);
  }
}

/** Number of units in the owner's cart (header badge). */
export async function cartCount(db: Executor, owner: CartOwner): Promise<number> {
  const cart = await findCart(db, owner);
  if (!cart) return 0;
  const [r] = (await db.execute(
    sql`select coalesce(sum(quantity), 0)::int as n from ${schema.cartItems} where cart_id = ${cart.id}`,
  )) as unknown as { n: number }[];
  return r?.n ?? 0;
}
