import {
  type Coupon,
  type CouponUsage,
  fromIst,
  type OfferCampaign,
  type QuoteLineInput,
  type ShippingRule,
} from '../src';

export const earlyBird: OfferCampaign = {
  id: 'c-early',
  name: 'Early-bird',
  priority: 10,
  stackableWithCoupons: false,
  combinable: false,
  scopes: [{ scope: 'category', refId: 'cat-books', grade: null }],
  tiers: [
    t('t-jan', '2027-01-01', '2027-02-01', 2000, '20% off till 31 Jan'),
    t('t-feb', '2027-02-01', '2027-03-01', 1500, '15% off till 28 Feb'),
    t('t-mar', '2027-03-01', '2027-04-01', 1000, '10% off till 31 Mar'),
  ],
};

export const winter: OfferCampaign = {
  id: 'c-winter',
  name: 'Winter stationery',
  priority: 5,
  stackableWithCoupons: true,
  combinable: true,
  scopes: [{ scope: 'category', refId: 'cat-stationery', grade: null }],
  tiers: [{ ...t('t-w', '2026-12-01', '2027-01-01', 1000, '10% off'), maxDiscountPaise: 10_000 }],
};

export function t(
  id: string,
  from: string,
  to: string | null,
  bp: number,
  label: string | null = null,
) {
  return {
    id,
    startsAt: fromIst(from),
    endsAt: to ? fromIst(to) : null,
    discountType: 'percent' as const,
    value: bp,
    maxDiscountPaise: null,
    label,
  };
}

export function line(
  id: string,
  price: number,
  opts: Partial<QuoteLineInput> & { cat?: string } = {},
): QuoteLineInput {
  const { cat = 'cat-books', ...rest } = opts;
  return {
    lineId: id,
    skuId: `sku-${id}`,
    productId: `p-${id}`,
    categoryIds: [cat, 'cat-root'],
    schoolIds: [],
    grades: [],
    isKit: false,
    quantity: 1,
    unitPricePaise: price,
    unitMrpPaise: price,
    gstRateBp: 0,
    weightG: 200,
    ...rest,
  };
}

export function coupon(over: Partial<Coupon> = {}): Coupon {
  return {
    id: 'cp',
    code: 'TEST',
    type: 'flat',
    value: 5000,
    maxDiscountPaise: null,
    minOrderPaise: 0,
    startsAt: fromIst('2026-01-01'),
    endsAt: null,
    usageLimit: null,
    perUserLimit: null,
    firstOrderOnly: false,
    stackableWithOffers: true,
    allowedSchoolIds: null,
    allowedSegments: null,
    active: true,
    scopes: [],
    ...over,
  };
}

export const usage = (over: Partial<CouponUsage> = {}): CouponUsage => ({
  totalUsed: 0,
  userUsed: 0,
  signedIn: true,
  isFirstOrder: true,
  schoolIds: [],
  segments: [],
  ...over,
});

export const rules: ShippingRule[] = [
  rule('pickup', 'pickup', 0),
  { ...rule('own', 'own_delivery', 4000), freeAbovePaise: 49_900 },
  { ...rule('courier', 'courier', 6000), stepG: 500, stepFeePaise: 3000, freeAbovePaise: 99_900 },
];

function rule(id: string, mode: ShippingRule['mode'], fee: number): ShippingRule {
  return {
    id,
    mode,
    weightFromG: 0,
    weightToG: null,
    feePaise: fee,
    stepG: null,
    stepFeePaise: null,
    freeAbovePaise: null,
    priority: 0,
  };
}
