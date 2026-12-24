import { type Executor, schema, sql } from '@gk/db';
import {
  type CouponProblem,
  type CouponUsage,
  type DisplayPrice,
  displayPrice,
  KitConfigError,
  priceKit,
  type Quote,
  quote,
  type QuoteLineInput,
  type ServiceMode,
} from '@gk/pricing';
import { DomainError, invalid } from '../errors';
import { uuidArray } from '../sql';
import {
  findCoupon,
  loadOfferCampaigns,
  loadOfferResolution,
  loadShippingRules,
  loadSkuPricing,
  type SkuPricing,
} from './load';

// ---------------------------------------------------------------- display prices

export interface OfferBadge {
  /** Price after the live offer. */
  pricePaise: number;
  label: string | null;
  /** When the current tier ends (ISO), for a countdown; null = open-ended. */
  endsAt: string | null;
  campaignId: string;
}

export const toBadge = (d: DisplayPrice): OfferBadge | null =>
  d.offer
    ? {
        pricePaise: d.pricePaise,
        label: d.offer.label,
        endsAt: d.offer.endsAt?.toISOString() ?? null,
        campaignId: d.offer.campaignId,
      }
    : null;

/**
 * Shelf prices for SKUs at `now`: the base price with the best live offer applied. `prices`
 * overrides the stored price (kits priced with deselected components).
 */
export async function offerPrices(
  db: Executor,
  skuIds: readonly string[],
  now: Date,
  prices?: ReadonlyMap<string, { pricePaise: number; mrpPaise: number }>,
): Promise<Map<string, DisplayPrice>> {
  const out = new Map<string, DisplayPrice>();
  if (skuIds.length === 0) return out;
  const [campaigns, resolution, skus] = await Promise.all([
    loadOfferCampaigns(db),
    loadOfferResolution(db),
    loadSkuPricing(db, skuIds),
  ]);
  for (const id of skuIds) {
    const s = skus.get(id);
    if (!s) continue;
    const p = prices?.get(id);
    out.set(
      id,
      displayPrice({
        targets: s,
        unitPricePaise: p?.pricePaise ?? s.unitPricePaise,
        unitMrpPaise: p?.mrpPaise ?? s.unitMrpPaise,
        campaigns,
        now,
        resolution,
      }),
    );
  }
  return out;
}

// ---------------------------------------------------------------- kits

interface KitDef {
  pricingMode: 'fixed' | 'components_minus_discount';
  discount: { type: 'percent' | 'flat'; value: number } | null;
  components: {
    componentSkuId: string;
    quantity: number;
    optional: boolean;
    unitPricePaise: number;
    unitMrpPaise: number;
  }[];
}

async function loadKits(db: Executor, kitSkuIds: readonly string[]): Promise<Map<string, KitDef>> {
  const out = new Map<string, KitDef>();
  if (kitSkuIds.length === 0) return out;
  const ids = uuidArray([...new Set(kitSkuIds)]);
  const [kits, comps] = await Promise.all([
    db
      .select()
      .from(schema.kits)
      .where(sql`${schema.kits.skuId} = any(${ids})`),
    db
      .select({
        kitSkuId: schema.kitComponents.kitSkuId,
        componentSkuId: schema.kitComponents.componentSkuId,
        quantity: schema.kitComponents.quantity,
        optional: schema.kitComponents.optional,
        unitPricePaise: schema.skus.pricePaise,
        unitMrpPaise: schema.skus.mrpPaise,
      })
      .from(schema.kitComponents)
      .innerJoin(schema.skus, sql`${schema.skus.id} = ${schema.kitComponents.componentSkuId}`)
      .where(sql`${schema.kitComponents.kitSkuId} = any(${ids})`)
      .orderBy(schema.kitComponents.sort),
  ]);
  for (const k of kits)
    out.set(k.skuId, {
      pricingMode: k.pricingMode,
      discount: k.kitDiscountType ? { type: k.kitDiscountType, value: k.kitDiscountValue! } : null,
      components: comps.filter((c) => c.kitSkuId === k.skuId),
    });
  return out;
}

// ---------------------------------------------------------------- cart quote

export interface QuoteLineRequest {
  /** Caller's key (cart line id); defaults to the index. */
  lineId?: string;
  skuId: string;
  quantity: number;
  deselectedComponentIds?: readonly string[];
  shipmentKey?: string | null;
  /**
   * A price agreed with an institution (bulk quote, D-180): GST-inclusive per unit, used instead
   * of the shelf price. Only server code sets it, from a quote an admin made.
   */
  agreedUnitPricePaise?: number;
}

export interface QuoteShipmentRequest {
  key: string;
  mode: ServiceMode;
  /** Selling (fulfilling) location; its state decides CGST/SGST vs IGST. */
  sellerLocationId: string;
  /** Delivery state; for pickup, leave null (the store's own state). */
  placeOfSupplyState: string | null;
  /** Back-ordered part of a split order: no delivery fee (D-160). */
  noFee?: boolean;
}

export interface QuoteCartInput {
  lines: readonly QuoteLineRequest[];
  couponCode?: string | null;
  userId?: string | null;
  /** Exclude this checkout's own coupon reservation from the usage counts. */
  checkoutSessionId?: string | null;
  shipments?: readonly QuoteShipmentRequest[];
  /** Pricing instant; defaults to the request time. */
  now?: Date;
  /** Skip offer campaigns (bulk quotes carry their own prices, D-180). */
  noOffers?: boolean;
}

export interface CartQuoteLine {
  lineId: string;
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  deselectedComponentIds: string[];
}

export interface CartQuote extends Omit<Quote, 'couponProblem'> {
  /** Coupon code as entered (normalised), or null. */
  couponCode: string | null;
  couponProblem: CouponProblem | null;
  items: CartQuoteLine[];
  pricedAt: string;
}

/**
 * Server-side price of a cart (SPEC §7: evaluated at order time). Uses only ids, quantities and
 * choices from the client; prices, offers, coupon rules and shipping come from the database.
 * Reads pricing config with the given executor (owner/service connection: coupons and settings
 * are not publicly readable).
 */
export async function quoteCart(db: Executor, input: QuoteCartInput): Promise<CartQuote> {
  const now = input.now ?? new Date();
  if (input.lines.length === 0) throw invalid('cart is empty');
  if (input.lines.length > 100) throw invalid('too many lines');
  const skus = await loadSkuPricing(
    db,
    input.lines.map((l) => l.skuId),
  );
  const kitIds = input.lines.filter((l) => skus.get(l.skuId)?.isKit).map((l) => l.skuId);
  const [campaigns, resolution, kits, rules] = await Promise.all([
    loadOfferCampaigns(db),
    loadOfferResolution(db),
    loadKits(db, kitIds),
    input.shipments?.length ? loadShippingRules(db) : Promise.resolve([]),
  ]);

  const items: CartQuoteLine[] = [];
  const lines: QuoteLineInput[] = input.lines.map((l, i) => {
    const s = skus.get(l.skuId);
    if (!s || !s.active)
      throw new DomainError('sku_unavailable', `SKU ${l.skuId} is not available`, 422, {
        skuId: l.skuId,
      });
    const bulk = l.agreedUnitPricePaise !== undefined;
    if (bulk && (!Number.isSafeInteger(l.agreedUnitPricePaise) || l.agreedUnitPricePaise! < 0))
      throw invalid('agreed price must be whole paise');
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > (bulk ? 10_000 : 999))
      throw invalid(bulk ? 'quantity must be 1..10000' : 'quantity must be 1..999');
    const deselected = [...new Set(l.deselectedComponentIds ?? [])];
    const unit = s.isKit ? kitUnit(s, kits, deselected) : unitOf(s, deselected);
    const lineId = l.lineId ?? String(i);
    items.push({
      lineId,
      skuId: s.skuId,
      skuCode: s.skuCode,
      title: s.title,
      productName: s.productName,
      deselectedComponentIds: deselected,
    });
    return {
      ...s,
      lineId,
      quantity: l.quantity,
      unitPricePaise: l.agreedUnitPricePaise ?? unit.pricePaise,
      unitMrpPaise: Math.max(unit.mrpPaise, l.agreedUnitPricePaise ?? 0),
      shipmentKey: l.shipmentKey ?? null,
    };
  });

  let shipments;
  if (input.shipments?.length) {
    const locIds = [...new Set(input.shipments.map((s) => s.sellerLocationId))];
    const locs = await db
      .select({ id: schema.locations.id, state: schema.locations.state })
      .from(schema.locations)
      .where(sql`${schema.locations.id} = any(${uuidArray(locIds)})`);
    const state = new Map(locs.map((l) => [l.id, l.state]));
    shipments = input.shipments.map((s) => {
      const seller = state.get(s.sellerLocationId);
      if (!seller) throw invalid(`unknown location ${s.sellerLocationId}`);
      return {
        key: s.key,
        mode: s.mode,
        sellerState: seller,
        placeOfSupplyState: s.mode === 'pickup' ? seller : (s.placeOfSupplyState ?? seller),
        ...(s.noFee ? { noFee: true } : {}),
      };
    });
  }

  const code = input.couponCode?.trim().toUpperCase() || null;
  let couponReq = null;
  let notFound = false;
  if (code) {
    const coupon = await findCoupon(db, code);
    if (!coupon) notFound = true;
    else
      couponReq = {
        coupon,
        usage: await couponUsage(db, coupon.id, input.userId ?? null, input.checkoutSessionId),
      };
  }

  const q = quote({
    now,
    lines,
    campaigns: input.noOffers ? [] : campaigns,
    resolution,
    coupon: couponReq,
    shipments,
    shippingRules: rules,
  });
  return {
    ...q,
    couponCode: code,
    couponProblem: notFound ? { code: 'not_found' } : q.couponProblem,
    items,
    pricedAt: now.toISOString(),
  };
}

function unitOf(s: SkuPricing, deselected: string[]) {
  if (deselected.length) throw invalid('only kits have optional components');
  return { pricePaise: s.unitPricePaise, mrpPaise: s.unitMrpPaise };
}

function kitUnit(s: SkuPricing, kits: Map<string, KitDef>, deselected: string[]) {
  const k = kits.get(s.skuId);
  if (!k) throw new DomainError('sku_unavailable', `kit ${s.skuCode} is not configured`, 422);
  try {
    const p = priceKit({
      pricingMode: k.pricingMode,
      fixedPricePaise: s.unitPricePaise,
      discount: k.discount,
      components: k.components,
      deselectedComponentIds: deselected,
    });
    return { pricePaise: p.pricePaise, mrpPaise: p.mrpPaise };
  } catch (e) {
    if (e instanceof KitConfigError) throw invalid(`kit: ${e.code}`);
    throw e;
  }
}

// ---------------------------------------------------------------- coupon usage

/** Segments a shopper belongs to, for coupon targeting (DECISIONS D-048). */
export const couponSegments = [
  'new_customer',
  'returning_customer',
  'school_parent',
  'staff',
] as const;
export type CouponSegment = (typeof couponSegments)[number];

/**
 * Usage counts and shopper facts for coupon rules. Redemptions count when confirmed, or reserved
 * by a checkout that is still live (open, payment pending or paid).
 */
export async function couponUsage(
  db: Executor,
  couponId: string,
  userId: string | null,
  excludeCheckoutSessionId?: string | null,
): Promise<CouponUsage> {
  const exclude = excludeCheckoutSessionId ?? null;
  const live = sql`(r.status = 'confirmed' or (r.status = 'reserved' and exists (
      select 1 from checkout_sessions cs where cs.id = r.checkout_session_id
        and cs.status in ('open', 'payment_pending', 'paid'))))
    and (${exclude}::uuid is null or r.checkout_session_id <> ${exclude}::uuid)`;
  type Row = {
    total: number;
    mine: number;
    first: boolean;
    schools: string[];
    has_school: boolean;
    staff: boolean;
  };
  const [row] = (await db.execute(sql`
    select
      (select count(*) from coupon_redemptions r where r.coupon_id = ${couponId} and ${live})::int as total,
      (select count(*) from coupon_redemptions r where r.coupon_id = ${couponId}
         and r.user_id = ${userId}::uuid and ${live})::int as mine,
      not exists (select 1 from orders o where o.user_id = ${userId}::uuid and o.status <> 'cancelled') as first,
      array(select distinct sp.school_id::text from student_profiles sp
            where sp.user_id = ${userId}::uuid and sp.school_id is not null) as schools,
      exists (select 1 from student_profiles sp where sp.user_id = ${userId}::uuid) as has_school,
      exists (select 1 from user_roles ur where ur.user_id = ${userId}::uuid) as staff
  `)) as unknown as Row[];
  const r = row!;
  const signedIn = userId !== null;
  const segments: CouponSegment[] = [];
  if (signedIn) {
    segments.push(r.first ? 'new_customer' : 'returning_customer');
    if (r.has_school) segments.push('school_parent');
    if (r.staff) segments.push('staff');
  }
  return {
    totalUsed: r.total,
    userUsed: signedIn ? r.mine : 0,
    signedIn,
    isFirstOrder: signedIn && r.first,
    schoolIds: signedIn ? r.schools : [],
    segments,
    userId,
  };
}
