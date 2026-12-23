import { describe, expect, it } from 'vitest';
import {
  activeTier,
  apportion,
  campaignCalendar,
  couponEligibility,
  displayPrice,
  fromIst,
  gstBreakup,
  istDate,
  isIntraState,
  priceKit,
  PricingError,
  quote,
  shippingFee,
  timeLeft,
  validateTiers,
} from '../src';
import { coupon, earlyBird, line, rules, t, usage, winter } from './fixtures';

const at = (s: string) => fromIst(s);
const book = line('b', 50_000); // ₹500 textbook

describe('IST time helpers', () => {
  it('parses IST wall-clock times', () => {
    expect(at('2027-01-31T23:59:59').toISOString()).toBe('2027-01-31T18:29:59.000Z');
    expect(at('2027-02-01').toISOString()).toBe('2027-01-31T18:30:00.000Z');
    expect(istDate(new Date('2027-01-31T18:30:00Z'))).toBe('2027-02-01');
    expect(() => at('2027-02-30')).toThrow(RangeError);
    expect(() => at('2026-02-29')).toThrow(RangeError);
    expect(at('2028-02-29').toISOString()).toBe('2028-02-28T18:30:00.000Z');
  });
  it('time left', () => {
    expect(timeLeft(at('2027-02-01'), at('2027-01-30T22:30'))).toMatchObject({
      days: 1,
      hours: 1,
      minutes: 30,
    });
    expect(timeLeft(at('2027-02-01'), at('2027-02-01'))).toBeNull();
    expect(timeLeft(null, at('2027-02-01'))).toBeNull();
  });
});

describe('tiered offers: Jan 20% / Feb 15% / Mar 10% / none from April', () => {
  const cases: [string, number, string | null][] = [
    ['2026-12-31T23:59:59', 50_000, null],
    ['2027-01-01T00:00', 40_000, 't-jan'],
    ['2027-01-15T12:00', 40_000, 't-jan'],
    ['2027-01-31T23:59:59', 40_000, 't-jan'],
    ['2027-02-01T00:00', 42_500, 't-feb'],
    ['2027-02-28T23:59:59', 42_500, 't-feb'],
    ['2027-03-01T00:00', 45_000, 't-mar'],
    ['2027-03-31T23:59:59', 45_000, 't-mar'],
    ['2027-04-01T00:00', 50_000, null],
    ['2027-06-01T00:00', 50_000, null],
  ];
  it.each(cases)('at %s IST the ₹500 book costs %i paise', (when, price, tier) => {
    const q = quote({ now: at(when), lines: [book], campaigns: [earlyBird] });
    expect(q.totals.totalPaise).toBe(price);
    expect(q.lines[0]!.offers[0]?.tierId ?? null).toBe(tier);
  });

  it('switches exactly at 1 Feb 00:00 IST (= 31 Jan 18:30 UTC)', () => {
    const before = new Date('2027-01-31T18:29:59.999Z');
    const after = new Date('2027-01-31T18:30:00.000Z');
    expect(activeTier(earlyBird, before)?.id).toBe('t-jan');
    expect(activeTier(earlyBird, after)?.id).toBe('t-feb');
  });

  it('leap year: a Feb tier ending 1 Mar covers 29 Feb 2028', () => {
    const leap = { ...earlyBird, tiers: [t('t-feb28', '2028-02-01', '2028-03-01', 1500)] };
    expect(activeTier(leap, at('2028-02-29T23:59:59'))?.id).toBe('t-feb28');
    expect(activeTier(leap, at('2028-03-01T00:00'))).toBeNull();
    const day = campaignCalendar(leap.tiers, '2028-02-28', 3);
    expect(day.map((d) => [d.date, d.tierId])).toEqual([
      ['2028-02-28', 't-feb28'],
      ['2028-02-29', 't-feb28'],
      ['2028-03-01', null],
    ]);
  });

  it('does not apply outside scope', () => {
    const pen = line('p', 10_000, { cat: 'cat-stationery' });
    const q = quote({ now: at('2027-01-10'), lines: [pen], campaigns: [earlyBird] });
    expect(q.totals.offerDiscountPaise).toBe(0);
  });

  it('display price carries the label and the end for a countdown', () => {
    const d = displayPrice({
      targets: book,
      unitPricePaise: 50_000,
      unitMrpPaise: 60_000,
      campaigns: [earlyBird],
      now: at('2027-01-31T20:00'),
    });
    expect(d).toMatchObject({ pricePaise: 40_000, basePricePaise: 50_000, mrpPaise: 60_000 });
    expect(d.offer?.label).toBe('20% off till 31 Jan');
    expect(timeLeft(d.offer!.endsAt, at('2027-01-31T20:00'))).toMatchObject({ days: 0, hours: 4 });
  });
});

describe('offer resolution and caps', () => {
  const flat = {
    id: 'c-flat',
    name: 'Flat ₹30',
    priority: 1,
    stackableWithCoupons: true,
    combinable: true,
    scopes: [{ scope: 'all' as const, refId: null, grade: null }],
    tiers: [{ ...t('t-flat', '2026-01-01', null, 3000), discountType: 'flat' as const }],
  };
  const pen = line('p', 20_000, { cat: 'cat-stationery', quantity: 2 }); // ₹400

  it('best_single picks the larger discount', () => {
    const q = quote({ now: at('2026-12-10'), lines: [pen], campaigns: [winter, flat] });
    // winter: 10% of 400 = 40; flat: 30 × 2 = 60
    expect(q.lines[0]!.offers.map((o) => o.campaignId)).toEqual(['c-flat']);
    expect(q.totals.offerDiscountPaise).toBe(6000);
  });

  it('combine stacks combinable offers in priority order', () => {
    const q = quote({
      now: at('2026-12-10'),
      lines: [pen],
      campaigns: [winter, flat],
      resolution: 'combine',
    });
    // winter first (priority 5): 4000; then flat on the rest: 6000
    expect(q.lines[0]!.offers.map((o) => [o.campaignId, o.discountPaise])).toEqual([
      ['c-winter', 4000],
      ['c-flat', 6000],
    ]);
  });

  it('combine falls back to best single when one offer is not combinable', () => {
    const q = quote({
      now: at('2026-12-10'),
      lines: [pen],
      campaigns: [{ ...winter, combinable: false }, flat],
      resolution: 'combine',
    });
    expect(q.lines[0]!.offers).toHaveLength(1);
  });

  it('flat offer never takes a line below zero', () => {
    const cheap = line('c', 2000, { cat: 'cat-stationery' });
    const q = quote({ now: at('2026-12-10'), lines: [cheap], campaigns: [flat] });
    expect(q.totals.totalPaise).toBe(0);
  });

  it('cap applies per order across lines (largest remainder)', () => {
    const a = line('a', 60_000, { cat: 'cat-stationery' });
    const b = line('b2', 50_003, { cat: 'cat-stationery' });
    const q = quote({ now: at('2026-12-10'), lines: [a, b], campaigns: [winter] });
    expect(q.totals.offerDiscountPaise).toBe(10_000);
    expect(q.lines.map((l) => l.offerDiscountPaise)).toEqual([5455, 4545]); // 6000 : 5000 of the ₹100 cap
  });

  it('validates tiers for the builder', () => {
    const problems = validateTiers([
      t('1', '2027-01-01', '2027-02-01', 2000),
      t('2', '2027-01-31', '2027-03-01', 1500),
      t('3', '2027-03-01', '2027-02-01', 20_000),
    ]);
    expect(problems.map((p) => p.code).sort()).toEqual([
      'ends_before_start',
      'overlaps',
      'percent_range',
    ]);
    expect(validateTiers(earlyBird.tiers)).toEqual([]);
  });

  it('calendar flags days where a tier changes mid-day', () => {
    const tiers = [{ ...t('x', '2027-01-01', null, 1000), startsAt: at('2027-01-02T10:00') }];
    const days = campaignCalendar(tiers, '2027-01-01', 3);
    expect(days.map((d) => [d.tierId, d.changes])).toEqual([
      [null, false],
      [null, true],
      ['x', false],
    ]);
  });
});

describe('coupons', () => {
  const now = at('2026-12-15');

  it('flat coupon apportioned across lines, summing exactly', () => {
    const lines = [
      line('x', 33_333, { cat: 'misc' }),
      line('y', 33_333, { cat: 'misc' }),
      line('z', 33_334, { cat: 'misc' }),
    ];
    const q = quote({
      now,
      lines,
      campaigns: [],
      coupon: { coupon: coupon({ value: 10_000 }), usage: usage() },
    });
    expect(q.coupon?.discountPaise).toBe(10_000);
    expect(q.lines.map((l) => l.couponDiscountPaise).reduce((a, b) => a + b)).toBe(10_000);
    expect(q.totals.totalPaise).toBe(90_000);
  });

  it('percent coupon with cap', () => {
    const c = coupon({ type: 'percent', value: 1000, maxDiscountPaise: 20_000 });
    const q = quote({
      now,
      lines: [line('x', 300_000, { cat: 'misc' })],
      campaigns: [],
      coupon: { coupon: c, usage: usage() },
    });
    expect(q.totals.couponDiscountPaise).toBe(20_000);
  });

  it('min order is checked on the post-offer subtotal', () => {
    const c = coupon({ minOrderPaise: 50_000 });
    // Jan: ₹500 book → ₹400 after offer: below ₹500 min.
    const stackable = { ...earlyBird, stackableWithCoupons: true };
    const q = quote({
      now: at('2027-01-10'),
      lines: [book],
      campaigns: [stackable],
      coupon: { coupon: c, usage: usage() },
    });
    expect(q.coupon).toBeNull();
    expect(q.couponProblem).toEqual({ code: 'min_order', minOrderPaise: 50_000 });
    // April: no offer, ₹500 meets the minimum exactly.
    const q2 = quote({
      now: at('2027-04-02'),
      lines: [book],
      campaigns: [stackable],
      coupon: { coupon: c, usage: usage() },
    });
    expect(q2.totals.totalPaise).toBe(45_000);
  });

  it('scope: not applicable to items in cart', () => {
    const c = coupon({ scopes: [{ scope: 'category', refId: 'cat-uniform', grade: null }] });
    const q = quote({ now, lines: [book], campaigns: [], coupon: { coupon: c, usage: usage() } });
    expect(q.couponProblem?.code).toBe('not_applicable');
  });

  it('scope by school and grade', () => {
    const kitLine = line('k', 100_000, { isKit: true, schoolIds: ['s1'], grades: [5] });
    const bySchool = coupon({ scopes: [{ scope: 'school', refId: 's1', grade: null }] });
    const byGrade = coupon({ scopes: [{ scope: 'grade', refId: null, grade: 6 }] });
    const byKit = coupon({ scopes: [{ scope: 'kit', refId: 'sku-k', grade: null }] });
    expect(
      quote({ now, lines: [kitLine], campaigns: [], coupon: { coupon: bySchool, usage: usage() } })
        .coupon,
    ).not.toBeNull();
    expect(
      quote({ now, lines: [kitLine], campaigns: [], coupon: { coupon: byGrade, usage: usage() } })
        .couponProblem?.code,
    ).toBe('not_applicable');
    expect(
      quote({ now, lines: [kitLine], campaigns: [], coupon: { coupon: byKit, usage: usage() } })
        .coupon,
    ).not.toBeNull();
  });

  it('eligibility errors in order', () => {
    const u = usage();
    expect(couponEligibility(coupon({ active: false }), u, now)?.code).toBe('inactive');
    expect(couponEligibility(coupon({ startsAt: at('2027-01-01') }), u, now)?.code).toBe(
      'not_started',
    );
    expect(couponEligibility(coupon({ endsAt: now }), u, now)?.code).toBe('expired');
    expect(couponEligibility(coupon({ endsAt: at('2026-12-15T00:00:01') }), u, now)).toBeNull();
    expect(couponEligibility(coupon({ usageLimit: 10 }), usage({ totalUsed: 10 }), now)?.code).toBe(
      'usage_limit_reached',
    );
    expect(
      couponEligibility(coupon({ perUserLimit: 1 }), usage({ signedIn: false }), now)?.code,
    ).toBe('login_required');
    expect(couponEligibility(coupon({ perUserLimit: 1 }), usage({ userUsed: 1 }), now)?.code).toBe(
      'per_user_limit_reached',
    );
    expect(
      couponEligibility(coupon({ firstOrderOnly: true }), usage({ isFirstOrder: false }), now)
        ?.code,
    ).toBe('first_order_only');
    expect(
      couponEligibility(coupon({ allowedSchoolIds: ['s1'] }), usage({ schoolIds: ['s2'] }), now)
        ?.code,
    ).toBe('school_not_eligible');
    expect(
      couponEligibility(
        coupon({ allowedSchoolIds: ['s1'] }),
        usage({ schoolIds: ['s2', 's1'] }),
        now,
      ),
    ).toBeNull();
    expect(couponEligibility(coupon({ allowedSegments: ['staff'] }), u, now)?.code).toBe(
      'segment_not_eligible',
    );
    expect(couponEligibility(coupon(), usage({ signedIn: false }), now)).toBeNull();
  });

  it('flat coupon larger than the cart is capped at the cart', () => {
    const q = quote({
      now,
      lines: [line('x', 3000, { cat: 'misc' })],
      campaigns: [],
      coupon: { coupon: coupon({ value: 5000 }), usage: usage() },
    });
    expect(q.totals.totalPaise).toBe(0);
  });
});

describe('stackability: best of both (DECISIONS Q4)', () => {
  const pct10 = coupon({ type: 'percent', value: 1000, stackableWithOffers: true });

  it('keeps a 20% offer over a 10% coupon on a non-stackable line', () => {
    const q = quote({
      now: at('2027-01-10'),
      lines: [book],
      campaigns: [earlyBird],
      coupon: { coupon: pct10, usage: usage() },
    });
    expect(q.totals.totalPaise).toBe(40_000);
    expect(q.coupon).toBeNull();
    expect(q.couponProblem?.code).toBe('not_combinable');
  });

  it('uses the coupon when it beats the offer (offer removed from that line)', () => {
    const big = coupon({ type: 'flat', value: 15_000, stackableWithOffers: true });
    const q = quote({
      now: at('2027-03-10'),
      lines: [book],
      campaigns: [earlyBird],
      coupon: { coupon: big, usage: usage() },
    });
    // March 10% = ₹50 off vs ₹150 coupon.
    expect(q.totals.totalPaise).toBe(35_000);
    expect(q.lines[0]!.offers).toEqual([]);
    expect(q.coupon?.replacedOfferLineIds).toEqual(['b']);
  });

  it('mixed cart: coupon on other lines while the offer stays', () => {
    const pen = line('p', 20_000, { cat: 'cat-stationery' });
    const q = quote({
      now: at('2027-01-10'),
      lines: [book, pen],
      campaigns: [earlyBird],
      coupon: { coupon: pct10, usage: usage() },
    });
    // Option A: offer 10000 on book + coupon 10% of pen 2000 = 12000; option B: coupon 10% of 70000 = 7000.
    expect(q.totals.offerDiscountPaise).toBe(10_000);
    expect(q.totals.couponDiscountPaise).toBe(2000);
    expect(q.coupon?.lineIds).toEqual(['p']);
  });

  it('coupon not stackable with any offer', () => {
    const c = coupon({ type: 'percent', value: 1000, stackableWithOffers: false });
    const pen = line('p', 20_000, { cat: 'cat-stationery' });
    const q = quote({
      now: at('2026-12-10'),
      lines: [pen],
      campaigns: [winter],
      coupon: { coupon: c, usage: usage() },
    });
    // 10% offer vs 10% coupon: equal → keep the offer.
    expect(q.totals.offerDiscountPaise).toBe(2000);
    expect(q.couponProblem?.code).toBe('not_combinable');
  });

  it('stackable offer + stackable coupon both apply; coupon on post-offer value', () => {
    const pen = line('p', 20_000, { cat: 'cat-stationery' });
    const q = quote({
      now: at('2026-12-10'),
      lines: [pen],
      campaigns: [winter],
      coupon: { coupon: pct10, usage: usage() },
    });
    expect(q.totals.offerDiscountPaise).toBe(2000);
    expect(q.totals.couponDiscountPaise).toBe(1800);
  });
});

describe('shipping', () => {
  it('courier base covers the first 500 g; each further started 500 g adds ₹30', () => {
    expect(shippingFee(rules, 'courier', 0, 0).feePaise).toBe(6000);
    expect(shippingFee(rules, 'courier', 500, 0).feePaise).toBe(6000);
    expect(shippingFee(rules, 'courier', 501, 0).feePaise).toBe(9000);
    expect(shippingFee(rules, 'courier', 1500, 0).feePaise).toBe(12_000);
  });
  it('free above threshold, pickup free, unknown mode errors', () => {
    expect(shippingFee(rules, 'own_delivery', 100, 49_899)).toMatchObject({
      feePaise: 4000,
      freeAbovePaise: 49_900,
    });
    expect(shippingFee(rules, 'own_delivery', 100, 49_900)).toMatchObject({
      feePaise: 0,
      freeByThreshold: true,
      freeAbovePaise: null,
    });
    expect(shippingFee([], 'pickup', 100, 0).freeAbovePaise).toBeNull();
    expect(shippingFee([], 'pickup', 100, 0).feePaise).toBe(0);
    expect(() => shippingFee([], 'courier', 100, 0)).toThrow(PricingError);
  });
  it('weight bands and priority', () => {
    const banded = [
      { ...rules[2]!, id: 'light', weightToG: 1000, stepG: null, feePaise: 5000 },
      { ...rules[2]!, id: 'heavy', weightFromG: 1000, stepG: null, feePaise: 9000 },
      { ...rules[2]!, id: 'promo', weightToG: 1000, stepG: null, feePaise: 1000, priority: 5 },
    ];
    expect(shippingFee(banded, 'courier', 999, 0).ruleId).toBe('promo');
    expect(shippingFee(banded, 'courier', 1000, 0).ruleId).toBe('heavy');
  });

  it('free-shipping coupon zeroes the fee, threshold uses post-discount value', () => {
    const fs = coupon({ type: 'free_shipping', value: 0, minOrderPaise: 30_000 });
    const lines = [line('x', 60_000, { cat: 'misc', weightG: 700, shipmentKey: 's1' })];
    const shipments = [
      {
        key: 's1',
        mode: 'courier' as const,
        sellerState: 'Karnataka',
        placeOfSupplyState: 'Karnataka',
      },
    ];
    const q = quote({
      now: at('2026-12-15'),
      lines,
      campaigns: [],
      shipments,
      shippingRules: rules,
      coupon: { coupon: fs, usage: usage() },
    });
    expect(q.shipments[0]).toMatchObject({
      feePaise: 9000,
      shippingDiscountPaise: 9000,
      chargedPaise: 0,
    });
    expect(q.totals.totalPaise).toBe(60_000);
    expect(q.coupon?.shippingDiscountPaise).toBe(9000);
    const noCoupon = quote({
      now: at('2026-12-15'),
      lines,
      campaigns: [],
      shipments,
      shippingRules: rules,
    });
    expect(noCoupon.totals.totalPaise).toBe(69_000);
  });

  it('every line must be in a known shipment when shipments are given', () => {
    expect(() =>
      quote({
        now: at('2026-12-15'),
        lines: [line('x', 100)],
        campaigns: [],
        shipments: [{ key: 's', mode: 'pickup', sellerState: 'KA', placeOfSupplyState: 'KA' }],
      }),
    ).toThrow(PricingError);
  });
});

describe('GST', () => {
  it('inclusive split', () => {
    expect(gstBreakup(11_800, 1800, true)).toEqual({
      taxablePaise: 10_000,
      cgstPaise: 900,
      sgstPaise: 900,
      igstPaise: 0,
    });
    expect(gstBreakup(11_800, 1800, false)).toEqual({
      taxablePaise: 10_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 1800,
    });
    expect(gstBreakup(10_001, 1200, true)).toEqual({
      taxablePaise: 8929,
      cgstPaise: 536,
      sgstPaise: 536,
      igstPaise: 0,
    });
    expect(gstBreakup(9999, 500, true)).toEqual({
      taxablePaise: 9523,
      cgstPaise: 238,
      sgstPaise: 238,
      igstPaise: 0,
    });
    expect(gstBreakup(101, 500, true)).toEqual({
      taxablePaise: 96,
      cgstPaise: 3,
      sgstPaise: 2,
      igstPaise: 0,
    });
    expect(gstBreakup(5000, 0, true).taxablePaise).toBe(5000);
  });
  it('state comparison ignores case and spacing', () => {
    expect(isIntraState('Karnataka', ' karnataka ')).toBe(true);
    expect(isIntraState('Karnataka', 'Tamil Nadu')).toBe(false);
  });
  it('order: lines on net value, shipping at the highest line rate, inter-state → IGST', () => {
    const lines = [
      line('book', 50_000, { gstRateBp: 0, shipmentKey: 's', weightG: 400 }),
      line('bag', 118_000, { cat: 'bags', gstRateBp: 1800, shipmentKey: 's', weightG: 800 }),
    ];
    const shipments = [
      {
        key: 's',
        mode: 'courier' as const,
        sellerState: 'Karnataka',
        placeOfSupplyState: 'Tamil Nadu',
      },
    ];
    const q = quote({
      now: at('2027-01-10'),
      lines,
      campaigns: [earlyBird],
      shipments,
      shippingRules: rules,
    });
    expect(q.lines[0]!.netPaise).toBe(40_000);
    expect(q.lines[0]!.gst.igstPaise).toBe(0);
    expect(q.lines[1]!.gst).toEqual({
      taxablePaise: 100_000,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 18_000,
    });
    // 1200 g courier: ₹60 + 2 × ₹30 = ₹120, but 1580 ≥ 999 → free.
    expect(q.shipments[0]!.chargedPaise).toBe(0);
    expect(q.totals.totalPaise).toBe(158_000);
    expect(q.totals.taxablePaise + q.totals.igstPaise).toBe(q.totals.totalPaise);
  });
  it('shipping GST when charged', () => {
    const lines = [line('bag', 11_800, { cat: 'bags', gstRateBp: 1800, shipmentKey: 's' })];
    const shipments = [
      {
        key: 's',
        mode: 'own_delivery' as const,
        sellerState: 'Karnataka',
        placeOfSupplyState: 'Karnataka',
      },
    ];
    const q = quote({
      now: at('2027-01-10'),
      lines,
      campaigns: [],
      shipments,
      shippingRules: rules,
    });
    expect(q.shipments[0]).toMatchObject({ chargedPaise: 4000, gstRateBp: 1800 });
    expect(q.shipments[0]!.gst).toEqual({
      taxablePaise: 3390,
      cgstPaise: 305,
      sgstPaise: 305,
      igstPaise: 0,
    });
    const t = q.totals;
    expect(t.taxablePaise + t.cgstPaise + t.sgstPaise + t.igstPaise).toBe(t.totalPaise);
  });
});

describe('kit with deselected components', () => {
  it('kit price from priceKit flows through offers and coupon', () => {
    const k = priceKit({
      pricingMode: 'components_minus_discount',
      discount: { type: 'percent', value: 1000 },
      components: [
        {
          componentSkuId: 'a',
          quantity: 1,
          optional: false,
          unitPricePaise: 60_000,
          unitMrpPaise: 60_000,
        },
        {
          componentSkuId: 'b',
          quantity: 2,
          optional: true,
          unitPricePaise: 10_000,
          unitMrpPaise: 12_000,
        },
      ],
      deselectedComponentIds: ['b'],
    });
    expect(k.pricePaise).toBe(54_000);
    const kit = line('kit', k.pricePaise, {
      isKit: true,
      unitMrpPaise: k.mrpPaise,
      cat: 'cat-books',
    });
    const q = quote({ now: at('2027-02-10'), lines: [kit], campaigns: [earlyBird] });
    // Feb 15% of 540 = 81
    expect(q.totals.totalPaise).toBe(45_900);
    expect(q.totals.savingsPaise).toBe(60_000 - 45_900);
  });
});

describe('apportion', () => {
  it('largest remainder, exact sum, deterministic ties', () => {
    expect(apportion(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(apportion(10, [0, 0])).toEqual([5, 5]);
    expect(apportion(7, [3, 0, 4])).toEqual([3, 0, 4]);
    expect(apportion(1, [5, 5])).toEqual([1, 0]);
    for (let n = 0; n < 200; n++) {
      const w = Array.from({ length: (n % 7) + 1 }, (_, i) => ((n * 7919 + i * 104729) % 9973) + 1);
      const total = (n * 31337) % 100_000;
      const parts = apportion(total, w);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
      parts.forEach((p, i) =>
        expect(Math.abs(p - (total * w[i]!) / w.reduce((a, b) => a + b))).toBeLessThan(1),
      );
    }
  });
});

describe('quote invariants', () => {
  it('totals add up for many random carts', () => {
    let seed = 42;
    const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
    for (let k = 0; k < 300; k++) {
      const lines = Array.from({ length: rnd(5) + 1 }, (_, i) =>
        line(`l${i}`, rnd(200_000), {
          cat: ['cat-books', 'cat-stationery', 'misc'][rnd(3)]!,
          quantity: rnd(4) + 1,
          gstRateBp: [0, 500, 1200, 1800][rnd(4)]!,
          shipmentKey: 's',
          unitMrpPaise: 250_000,
        }),
      );
      const c = coupon({
        type: rnd(2) ? 'percent' : 'flat',
        value: rnd(2) ? 1000 : 7000,
        stackableWithOffers: rnd(2) === 0,
      });
      const base = {
        now: at(rnd(2) ? '2027-01-10' : '2026-12-10'),
        lines,
        campaigns: [earlyBird, winter],
        shipments: [
          {
            key: 's',
            mode: 'courier' as const,
            sellerState: 'KA',
            placeOfSupplyState: rnd(2) ? 'KA' : 'TN',
          },
        ],
        shippingRules: rules,
      };
      const q = quote({ ...base, coupon: { coupon: c, usage: usage() } });
      const t = q.totals;
      expect(t.subtotalPaise - t.offerDiscountPaise - t.couponDiscountPaise).toBe(
        t.merchandisePaise,
      );
      expect(t.taxablePaise + t.cgstPaise + t.sgstPaise + t.igstPaise).toBe(t.totalPaise);
      for (const l of q.lines) expect(l.netPaise).toBeGreaterThanOrEqual(0);
      // A coupon never makes the order dearer than without it.
      expect(t.totalPaise).toBeLessThanOrEqual(quote(base).totals.totalPaise);
    }
  });
});
