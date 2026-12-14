import { describe, expect, it } from 'vitest';
import {
  badgeFor,
  computeAvailability,
  pickupReadiness,
  type SkuStockInfo,
} from '../src/availability';
import type { CandidateLocation, ServiceContext } from '../src/locations/context';

const hours = {
  mon: [['09:00', '17:00']],
  tue: [['09:00', '17:00']],
  wed: [['09:00', '17:00']],
  thu: [['09:00', '17:00']],
  fri: [['09:00', '17:00']],
  sat: [['09:00', '13:00']],
} as never;
const WED_10 = new Date('2027-01-06T10:00:00+05:30');

const cityStore: CandidateLocation = {
  locationId: 'S1',
  code: 'S1',
  name: 'City Store',
  type: 'school_store',
  city: 'Town',
  schoolName: 'Town School',
  pickupHours: hours,
  pickup: { etaMinDays: 0, etaMaxDays: 1 },
  ownDelivery: { etaMinDays: 1, etaMaxDays: 2 },
  courier: { etaMinDays: 2, etaMaxDays: 4 },
};
const otherStore: CandidateLocation = {
  locationId: 'S2',
  code: 'S2',
  name: 'Other City Store',
  type: 'school_store',
  city: 'Elsewhere',
  schoolName: null,
  pickupHours: hours,
  courier: { etaMinDays: 2, etaMaxDays: 4 },
};
const central: CandidateLocation = {
  locationId: 'C',
  code: 'C',
  name: 'Central',
  type: 'central_warehouse',
  city: 'Hub',
  schoolName: null,
  pickupHours: {},
  courier: { etaMinDays: 3, etaMaxDays: 6 },
};

const ctx = (...candidates: CandidateLocation[]): ServiceContext => ({
  pincode: '111111',
  known: true,
  info: { pincode: '111111', city: 'Town', district: 'Town', state: 'State', lat: null, lng: null },
  candidates,
});
const standard = (stock: Record<string, number>, active = true): SkuStockInfo => ({
  kind: 'standard',
  active,
  stock: new Map(Object.entries(stock)),
});
const run = (
  context: ServiceContext,
  info: SkuStockInfo,
  qty = 1,
  now = WED_10,
  extra: Partial<Parameters<typeof computeAvailability>[0]> = {},
) =>
  computeAvailability({
    context,
    items: [{ skuId: 'X', quantity: qty }],
    skus: new Map([['X', info]]),
    componentStock: new Map(),
    now,
    ...extra,
  }).items[0]!;

describe('computeAvailability: modes (SPEC §4)', () => {
  it('in stock at a store in the user city → pickup and home delivery (own delivery first)', () => {
    const r = run(ctx(cityStore, central), standard({ S1: 5, C: 50 }));
    expect(r.serviceable).toBe(true);
    expect(r.pickupLocations.map((p) => p.locationId)).toEqual(['S1']);
    expect(r.pickupLocations[0]!.ready).toEqual({ when: 'today', date: '2027-01-06' });
    expect(r.deliveryOptions.map((d) => [d.locationId, d.mode])).toEqual([
      ['S1', 'own_delivery'],
      ['C', 'courier'],
    ]);
    expect(r.bestDelivery?.mode).toBe('own_delivery');
  });

  it('only in another city store or central → delivery only, no pickup', () => {
    const r = run(ctx(cityStore, otherStore, central), standard({ S2: 3, C: 1 }));
    expect(r.pickupLocations).toEqual([]);
    expect(r.deliveryOptions.map((d) => d.locationId)).toEqual(['S2', 'C']);
  });

  it('ties on ETA prefer central stock over a store', () => {
    const fastCentral = { ...central, courier: { etaMinDays: 2, etaMaxDays: 4 } };
    const r = run(ctx(otherStore, fastCentral), standard({ S2: 3, C: 3 }));
    expect(r.deliveryOptions.map((d) => d.locationId)).toEqual(['C', 'S2']);
  });

  it('a location qualifies only if it alone has the full quantity', () => {
    const r = run(ctx(cityStore, central), standard({ S1: 2, C: 2 }), 3);
    expect(r.serviceable).toBe(false);
    expect(r.reason).toBe('out_of_stock');
    expect(r.maxQuantity).toBe(2);
  });

  it('reports unknown pincodes, unserviceable pincodes and inactive SKUs', () => {
    expect(run({ ...ctx(), known: false, info: null }, standard({})).reason).toBe(
      'unknown_pincode',
    );
    expect(run(ctx(), standard({ S1: 1 })).reason).toBe('not_serviceable');
    expect(run(ctx(cityStore), standard({ S1: 9 }, false)).reason).toBe('inactive');
  });

  it('negative available (should never happen) counts as zero', () => {
    expect(run(ctx(cityStore), standard({ S1: -3 })).serviceable).toBe(false);
  });
});

describe('computeAvailability: kits', () => {
  const kit: SkuStockInfo = {
    kind: 'virtual_kit',
    active: true,
    components: [
      { componentSkuId: 'book', quantity: 1, optional: false, active: true },
      { componentSkuId: 'notebook', quantity: 4, optional: false, active: true },
      { componentSkuId: 'atlas', quantity: 1, optional: true, active: true },
    ],
  };
  const componentStock = new Map([
    ['book', new Map([['S1', 10]])],
    ['notebook', new Map([['S1', 9]])], // 9 / 4 = 2 kits
    ['atlas', new Map([['S1', 0]])],
  ]);
  const runKit = (deselected: string[], qty = 1) =>
    computeAvailability({
      context: ctx(cityStore),
      items: [{ skuId: 'K', quantity: qty, deselectedComponentIds: deselected }],
      skus: new Map([['K', kit]]),
      componentStock,
      now: WED_10,
    }).items[0]!;

  it('virtual kit stock is the minimum over components ÷ quantity', () => {
    expect(runKit([]).serviceable).toBe(false); // atlas out of stock
    const withoutAtlas = runKit(['atlas']);
    expect(withoutAtlas.serviceable).toBe(true);
    expect(withoutAtlas.pickupLocations[0]!.available).toBe(2);
    expect(runKit(['atlas'], 3).serviceable).toBe(false);
  });

  it('refuses to deselect mandatory components or deselect on a non-kit', () => {
    expect(runKit(['book']).reason).toBe('invalid_configuration');
    const r = computeAvailability({
      context: ctx(cityStore),
      items: [{ skuId: 'X', deselectedComponentIds: ['a'] }],
      skus: new Map([['X', standard({ S1: 1 })]]),
      componentStock: new Map(),
      now: WED_10,
    }).items[0]!;
    expect(r.reason).toBe('invalid_configuration');
  });

  it('an inactive component makes the kit unavailable', () => {
    const inactive: SkuStockInfo = {
      ...kit,
      components: kit.components.map((c) =>
        c.componentSkuId === 'book' ? { ...c, active: false } : c,
      ),
    };
    const r = computeAvailability({
      context: ctx(cityStore),
      items: [{ skuId: 'K', deselectedComponentIds: ['atlas'] }],
      skus: new Map([['K', inactive]]),
      componentStock,
      now: WED_10,
    }).items[0]!;
    expect(r.serviceable).toBe(false);
  });
});

describe('pickupReadiness (IST)', () => {
  it('today when open with an hour to spare, else next open day', () => {
    expect(pickupReadiness(hours, new Date('2027-01-06T15:59:00+05:30'))).toEqual({
      when: 'today',
      date: '2027-01-06',
    });
    expect(pickupReadiness(hours, new Date('2027-01-06T16:30:00+05:30'))).toEqual({
      when: 'tomorrow',
      date: '2027-01-07',
    });
    // Saturday after 12:00 → Monday (Sunday closed)
    expect(pickupReadiness(hours, new Date('2027-01-09T12:30:00+05:30'))).toEqual({
      when: 'later',
      date: '2027-01-11',
    });
  });
  it('uses IST, not UTC: 23:00 UTC Tuesday is 04:30 Wednesday IST', () => {
    expect(pickupReadiness(hours, new Date('2027-01-05T23:00:00Z'))).toEqual({
      when: 'today',
      date: '2027-01-06',
    });
  });
  it('no hours → no pickup option', () => {
    expect(pickupReadiness({}, WED_10)).toBeNull();
    const r = run(ctx({ ...cityStore, pickupHours: {} }), standard({ S1: 5 }));
    expect(r.pickupLocations).toEqual([]);
    expect(r.deliveryOptions.length).toBe(1);
  });
});

describe('badgeFor', () => {
  it('prefers pickup, else the fastest delivery', () => {
    const a = run(ctx(cityStore), standard({ S1: 1 }));
    expect(badgeFor([a])).toEqual({
      kind: 'pickup',
      when: 'today',
      date: '2027-01-06',
      locationName: 'Town School',
    });
    const b = run(ctx(otherStore, central), standard({ S2: 1, C: 1 }));
    expect(badgeFor([b])).toEqual({ kind: 'delivery', etaMinDays: 2, etaMaxDays: 4 });
    expect(badgeFor([run(ctx(cityStore), standard({}))])).toBeNull();
  });
});
