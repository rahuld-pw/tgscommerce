import { apportion } from './apportion';
import {
  type Coupon,
  type CouponProblem,
  type CouponType,
  type CouponUsage,
  couponEligibility,
  couponMerchandiseDiscount,
} from './coupons';
import { PricingError } from './errors';
import { type GstBreakup, assertRateBp, gstBreakup, isIntraState } from './gst';
import { assertPaise } from './money';
import {
  type AppliedOffer,
  type OfferCampaign,
  type OfferResolution,
  activeTier,
  lineOffers,
} from './offers';
import { type LineTargets, matchesScopes } from './scope';
import { type ServiceMode, type ShippingRule, shippingFee } from './shipping';

export interface QuoteLineInput extends LineTargets {
  lineId: string;
  quantity: number;
  /** Selling price of one unit, GST-inclusive (kits: as priced by priceKit). */
  unitPricePaise: number;
  unitMrpPaise: number;
  gstRateBp: number;
  /** Weight of one unit. */
  weightG: number;
  /** Which shipment the line travels in (required when shipments are given). */
  shipmentKey?: string | null;
}

export interface Supply {
  /** State of the selling location. */
  sellerState: string;
  /** Delivery address state, or the store's state for pickup. */
  placeOfSupplyState: string;
}

export interface QuoteShipmentInput extends Supply {
  key: string;
  mode: ServiceMode;
  /** No delivery fee: the back-ordered part of an order the shop chose to split (D-160). */
  noFee?: boolean;
}

export interface QuoteInput {
  /** The instant prices are evaluated at. Never read from a clock inside the engine. */
  now: Date;
  lines: readonly QuoteLineInput[];
  campaigns: readonly OfferCampaign[];
  resolution?: OfferResolution;
  coupon?: { coupon: Coupon; usage: CouponUsage } | null;
  shipments?: readonly QuoteShipmentInput[];
  shippingRules?: readonly ShippingRule[];
  /** GST split for lines not in a shipment (estimates). Default: intra-state. */
  defaultSupply?: Supply | null;
}

export interface QuoteLine {
  lineId: string;
  skuId: string;
  quantity: number;
  unitPricePaise: number;
  unitMrpPaise: number;
  /** unitMrp × quantity. */
  mrpPaise: number;
  /** unitPrice × quantity. */
  grossPaise: number;
  offers: AppliedOffer[];
  offerDiscountPaise: number;
  couponDiscountPaise: number;
  /** What the customer pays for the line (GST-inclusive). */
  netPaise: number;
  gstRateBp: number;
  gst: GstBreakup;
  shipmentKey: string | null;
}

export interface QuoteShipment {
  key: string;
  mode: ServiceMode;
  weightG: number;
  /** Net value of the shipment's lines. */
  merchandisePaise: number;
  ruleId: string | null;
  feePaise: number;
  freeByThreshold: boolean;
  /**
   * Still charged, but free once the shipment's goods reach this value (D-153); null when already
   * free, waived by a coupon, or the rule has no threshold.
   */
  freeAbovePaise: number | null;
  /** Waived by a free-shipping coupon. */
  shippingDiscountPaise: number;
  chargedPaise: number;
  /** Highest GST rate among the shipment's lines (DECISIONS D-009). */
  gstRateBp: number;
  gst: GstBreakup;
}

export interface AppliedCoupon {
  couponId: string;
  code: string;
  type: CouponType;
  discountPaise: number;
  shippingDiscountPaise: number;
  lineIds: string[];
  /** The coupon beat a non-stackable offer, which was removed from these lines. */
  replacedOfferLineIds: string[];
}

export interface QuoteTotals {
  mrpPaise: number;
  /** Σ selling price × qty, before offers. */
  subtotalPaise: number;
  offerDiscountPaise: number;
  couponDiscountPaise: number;
  /** Σ line net. */
  merchandisePaise: number;
  shippingFeePaise: number;
  shippingDiscountPaise: number;
  shippingPaise: number;
  totalPaise: number;
  /** MRP − what is paid for goods, plus waived shipping. */
  savingsPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

export interface Quote {
  lines: QuoteLine[];
  shipments: QuoteShipment[];
  coupon: AppliedCoupon | null;
  /** Why the requested coupon was not applied. */
  couponProblem: CouponProblem | null;
  totals: QuoteTotals;
}

interface CouponPlan {
  coupon: Coupon;
  lineDiscounts: number[];
  mask: boolean[];
  replaced: boolean[];
}

/**
 * Price an order (PLAN §E.3): selling price → offers per line (order caps per offer) → coupon
 * (scope, min order on the post-offer subtotal, cap, stackability "best of both") → shipping per
 * shipment → GST per line and per shipment → totals. Pure and deterministic.
 */
export function quote(input: QuoteInput): Quote {
  const lines = input.lines;
  validateLines(lines);
  const resolution = input.resolution ?? 'best_single';
  const gross = lines.map((l) => l.unitPricePaise * l.quantity);
  const raw = lines.map((l, i) =>
    lineOffers(input.campaigns, l, gross[i]!, l.quantity, input.now, resolution),
  );
  const capped = (offers: AppliedOffer[][]) => applyOfferCaps(offers, input.campaigns, input.now);
  const offers = capped(raw);
  const finish = (o: AppliedOffer[][], plan: CouponPlan | null, problem: CouponProblem | null) =>
    build(input, gross, o, plan, problem);

  const req = input.coupon;
  if (!req) return finish(offers, null, null);
  const { coupon, usage } = req;
  const problem = couponEligibility(coupon, usage, input.now);
  if (problem) return finish(offers, null, problem);

  const eligible = lines.map((l) => matchesScopes(coupon.scopes, l));
  if (!eligible.some(Boolean)) return finish(offers, null, { code: 'not_applicable' });
  const conflicts = (o: AppliedOffer[]) =>
    o.length > 0 && (!coupon.stackableWithOffers || o.some((x) => !x.stackableWithCoupons));
  const conflict = lines.map((_, i) => eligible[i]! && conflicts(offers[i]!));

  const none = lines.map(() => false);
  const planA = planCoupon(
    coupon,
    gross,
    offers,
    eligible.map((e, i) => e && !conflict[i]),
    none,
  );
  if (!conflict.some(Boolean))
    return 'problem' in planA ? finish(offers, null, planA.problem) : finish(offers, planA, null);

  // Option B: the coupon replaces the conflicting offers.
  const offersB = capped(raw.map((o, i) => (conflict[i] ? [] : o)));
  const planB = planCoupon(coupon, gross, offersB, eligible, conflict);
  const base = finish(offers, null, null);
  const qA = 'problem' in planA ? null : finish(offers, planA, null);
  const qB = 'problem' in planB ? null : finish(offersB, planB, null);
  if (qA && qB) return qB.totals.totalPaise < qA.totals.totalPaise ? qB : qA;
  if (qA) return qA;
  if (qB && qB.totals.totalPaise < base.totals.totalPaise) return qB;
  // The coupon can't beat the offers it would replace, or fails on its own (e.g. min order).
  return {
    ...base,
    couponProblem: 'problem' in planB ? planB.problem : { code: 'not_combinable' },
  };
}

function planCoupon(
  coupon: Coupon,
  gross: readonly number[],
  offers: readonly AppliedOffer[][],
  mask: boolean[],
  replaced: boolean[],
): CouponPlan | { problem: CouponProblem } {
  if (!mask.some(Boolean)) return { problem: { code: 'not_combinable' } };
  const postOffer = gross.map((g, i) => g - sumOf(offers[i]!));
  const subtotal = postOffer.reduce((a, b) => a + b, 0);
  if (subtotal < coupon.minOrderPaise)
    return { problem: { code: 'min_order', minOrderPaise: coupon.minOrderPaise } };
  const weights = postOffer.map((v, i) => (mask[i] ? v : 0));
  const eligibleTotal = weights.reduce((a, b) => a + b, 0);
  const discount = couponMerchandiseDiscount(coupon, eligibleTotal);
  const lineDiscounts = eligibleTotal === 0 ? weights.map(() => 0) : apportion(discount, weights);
  return { coupon, lineDiscounts, mask, replaced };
}

function build(
  input: QuoteInput,
  gross: readonly number[],
  offers: readonly AppliedOffer[][],
  plan: CouponPlan | null,
  couponProblem: CouponProblem | null,
): Quote {
  const intraDefault = input.defaultSupply
    ? isIntraState(input.defaultSupply.sellerState, input.defaultSupply.placeOfSupplyState)
    : true;
  const shipIn = new Map((input.shipments ?? []).map((s) => [s.key, s]));
  const lineIntra = (key: string | null) => {
    const s = key === null ? undefined : shipIn.get(key);
    return s ? isIntraState(s.sellerState, s.placeOfSupplyState) : intraDefault;
  };

  const lines: QuoteLine[] = input.lines.map((l, i) => {
    const offerDiscountPaise = sumOf(offers[i]!);
    const couponDiscountPaise = plan?.lineDiscounts[i] ?? 0;
    const netPaise = gross[i]! - offerDiscountPaise - couponDiscountPaise;
    const key = l.shipmentKey ?? null;
    if (input.shipments && (key === null || !shipIn.has(key)))
      throw new PricingError('unknown_shipment', `line ${l.lineId}`);
    return {
      lineId: l.lineId,
      skuId: l.skuId,
      quantity: l.quantity,
      unitPricePaise: l.unitPricePaise,
      unitMrpPaise: l.unitMrpPaise,
      mrpPaise: l.unitMrpPaise * l.quantity,
      grossPaise: gross[i]!,
      offers: offers[i]!,
      offerDiscountPaise,
      couponDiscountPaise,
      netPaise,
      gstRateBp: l.gstRateBp,
      gst: gstBreakup(netPaise, l.gstRateBp, lineIntra(key)),
      shipmentKey: key,
    };
  });

  const freeShipping = plan?.coupon.type === 'free_shipping';
  const shipments: QuoteShipment[] = (input.shipments ?? []).map((s) => {
    let weightG = 0;
    let merchandisePaise = 0;
    let gstRateBp = 0;
    input.lines.forEach((l, i) => {
      if (l.shipmentKey !== s.key) return;
      weightG += l.weightG * l.quantity;
      merchandisePaise += lines[i]!.netPaise;
      gstRateBp = Math.max(gstRateBp, l.gstRateBp);
    });
    const fee = s.noFee
      ? { ruleId: null, feePaise: 0, freeByThreshold: false, freeAbovePaise: null }
      : shippingFee(input.shippingRules ?? [], s.mode, weightG, merchandisePaise);
    const shippingDiscountPaise = freeShipping ? fee.feePaise : 0;
    const chargedPaise = fee.feePaise - shippingDiscountPaise;
    return {
      key: s.key,
      mode: s.mode,
      weightG,
      merchandisePaise,
      ruleId: fee.ruleId,
      feePaise: fee.feePaise,
      freeByThreshold: fee.freeByThreshold,
      freeAbovePaise: shippingDiscountPaise > 0 ? null : fee.freeAbovePaise,
      shippingDiscountPaise,
      chargedPaise,
      gstRateBp,
      gst: gstBreakup(chargedPaise, gstRateBp, isIntraState(s.sellerState, s.placeOfSupplyState)),
    };
  });

  const sum = <T>(xs: readonly T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
  const merchandisePaise = sum(lines, (l) => l.netPaise);
  const shippingFeePaise = sum(shipments, (s) => s.feePaise);
  const shippingDiscountPaise = sum(shipments, (s) => s.shippingDiscountPaise);
  const shippingPaise = shippingFeePaise - shippingDiscountPaise;
  const mrpPaise = sum(lines, (l) => l.mrpPaise);
  const gstAll = [...lines.map((l) => l.gst), ...shipments.map((s) => s.gst)];
  const totals: QuoteTotals = {
    mrpPaise,
    subtotalPaise: sum(lines, (l) => l.grossPaise),
    offerDiscountPaise: sum(lines, (l) => l.offerDiscountPaise),
    couponDiscountPaise: sum(lines, (l) => l.couponDiscountPaise),
    merchandisePaise,
    shippingFeePaise,
    shippingDiscountPaise,
    shippingPaise,
    totalPaise: merchandisePaise + shippingPaise,
    savingsPaise: mrpPaise - merchandisePaise + shippingDiscountPaise,
    taxablePaise: sum(gstAll, (g) => g.taxablePaise),
    cgstPaise: sum(gstAll, (g) => g.cgstPaise),
    sgstPaise: sum(gstAll, (g) => g.sgstPaise),
    igstPaise: sum(gstAll, (g) => g.igstPaise),
  };

  const coupon: AppliedCoupon | null = plan
    ? {
        couponId: plan.coupon.id,
        code: plan.coupon.code,
        type: plan.coupon.type,
        discountPaise: totals.couponDiscountPaise,
        shippingDiscountPaise,
        lineIds: input.lines.filter((_, i) => plan.mask[i]).map((l) => l.lineId),
        replacedOfferLineIds: input.lines.filter((_, i) => plan.replaced[i]).map((l) => l.lineId),
      }
    : null;
  return { lines, shipments, coupon, couponProblem, totals };
}

/** Each offer tier's cap is per order: scale its line amounts down to the cap (largest remainder). */
function applyOfferCaps(
  offers: readonly AppliedOffer[][],
  campaigns: readonly OfferCampaign[],
  now: Date,
): AppliedOffer[][] {
  const out = offers.map((o) => o.map((x) => ({ ...x })));
  const byCampaign = new Map<string, AppliedOffer[]>();
  for (const o of out)
    for (const x of o) byCampaign.set(x.campaignId, [...(byCampaign.get(x.campaignId) ?? []), x]);
  for (const [id, applied] of byCampaign) {
    const c = campaigns.find((k) => k.id === id);
    const cap = c ? (activeTier(c, now)?.maxDiscountPaise ?? null) : null;
    const total = sumOf(applied);
    if (cap === null || total <= cap) continue;
    const parts = apportion(
      cap,
      applied.map((x) => x.discountPaise),
    );
    applied.forEach((x, k) => (x.discountPaise = parts[k]!));
  }
  return out.map((o) => o.filter((x) => x.discountPaise > 0));
}

function validateLines(lines: readonly QuoteLineInput[]) {
  const ids = new Set<string>();
  for (const l of lines) {
    if (ids.has(l.lineId)) throw new PricingError('invalid_line', `duplicate ${l.lineId}`);
    ids.add(l.lineId);
    if (!Number.isInteger(l.quantity) || l.quantity <= 0)
      throw new PricingError('invalid_line', `quantity of ${l.lineId}`);
    assertPaise(l.unitPricePaise, 'unitPricePaise');
    assertPaise(l.unitMrpPaise, 'unitMrpPaise');
    if (l.unitPricePaise > l.unitMrpPaise)
      throw new PricingError('invalid_line', `price above MRP on ${l.lineId}`);
    assertRateBp(l.gstRateBp);
    if (!Number.isInteger(l.weightG) || l.weightG < 0)
      throw new PricingError('invalid_line', `weight of ${l.lineId}`);
  }
}

const sumOf = (o: readonly AppliedOffer[]) => o.reduce((a, x) => a + x.discountPaise, 0);

// ---------- Display price (listing / PDP) ----------

export interface DisplayPrice {
  /** Price after the best live offer. */
  pricePaise: number;
  /** Selling price before offers. */
  basePricePaise: number;
  mrpPaise: number;
  offer: AppliedOffer | null;
}

/** One unit's shelf price with live offers (no coupon, no shipping). */
export function displayPrice(args: {
  targets: LineTargets;
  unitPricePaise: number;
  unitMrpPaise: number;
  campaigns: readonly OfferCampaign[];
  now: Date;
  resolution?: OfferResolution;
}): DisplayPrice {
  const offers = lineOffers(
    args.campaigns,
    args.targets,
    args.unitPricePaise,
    1,
    args.now,
    args.resolution ?? 'best_single',
  );
  const discount = sumOf(offers);
  return {
    pricePaise: args.unitPricePaise - discount,
    basePricePaise: args.unitPricePaise,
    mrpPaise: args.unitMrpPaise,
    // With combined offers, report the one ending soonest (it changes the price first).
    offer:
      offers.length === 0
        ? null
        : {
            ...[...offers].sort(
              (a, b) => (a.endsAt?.getTime() ?? Infinity) - (b.endsAt?.getTime() ?? Infinity),
            )[0]!,
            discountPaise: discount,
          },
  };
}
