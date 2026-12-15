import { describe, expect, it } from 'vitest';
import { type AllocLine, allocate, type DeliveryLocation } from '../src/checkout/allocate';

const loc = (
  id: string,
  mode: DeliveryLocation['mode'],
  eta: [number, number],
  type: DeliveryLocation['locationType'] = 'school_store',
): DeliveryLocation => ({
  locationId: id,
  code: id.toUpperCase(),
  name: id,
  locationType: type,
  mode,
  etaMinDays: eta[0],
  etaMaxDays: eta[1],
});

const line = (
  id: string,
  qty: number,
  stock: Record<string, number>,
  extra: Partial<AllocLine> = {},
): AllocLine => ({
  lineId: id,
  skuId: `sku-${id}`,
  stockKey: `sku-${id}`,
  quantity: qty,
  fulfilment: 'delivery',
  pickupLocationId: null,
  available: new Map(Object.entries(stock)),
  pickup: new Map(),
  unitValuePaise: 1000,
  openBox: false,
  ...extra,
});

const storeA = loc('a', 'own_delivery', [1, 2]);
const storeB = loc('b', 'own_delivery', [1, 2]);
const central = loc('c', 'courier', [3, 5], 'central_warehouse');
const base = { deliveryLocations: [storeA, storeB, central], transferDays: 2 };

describe('allocate', () => {
  it('fixes pickup lines to the chosen store and flags missing stock', () => {
    const plan = allocate({
      ...base,
      shipTogether: false,
      lines: [
        line(
          'p1',
          2,
          { a: 5 },
          {
            fulfilment: 'pickup',
            pickupLocationId: 'a',
            pickup: new Map([['a', { readyDate: '2026-12-16' }]]),
          },
        ),
        line(
          'p2',
          9,
          { a: 5 },
          {
            fulfilment: 'pickup',
            pickupLocationId: 'a',
            pickup: new Map([['a', { readyDate: '2026-12-16' }]]),
          },
        ),
      ],
    });
    expect(plan.shipments).toHaveLength(1);
    expect(plan.shipments[0]).toMatchObject({
      key: 'pickup:a',
      mode: 'pickup',
      readyDate: '2026-12-16',
    });
    expect(plan.parts).toEqual([expect.objectContaining({ lineId: 'p1', sourceLocationId: 'a' })]);
    expect(plan.problems).toEqual([{ lineId: 'p2', code: 'pickup_unavailable', maxQuantity: 5 }]);
  });

  it('picks own delivery over courier and groups lines when ETAs tie', () => {
    const plan = allocate({
      ...base,
      shipTogether: false,
      lines: [line('x', 1, { a: 3, b: 3, c: 9 }), line('y', 1, { b: 3, c: 9 })],
    });
    // Both lines can go from B in the same time, so one shipment instead of A + B.
    expect(plan.shipments.map((s) => s.key)).toEqual(['own_delivery:b']);
    expect(plan.problems).toEqual([]);
  });

  it('splits a line across locations only when no single one has enough', () => {
    const plan = allocate({ ...base, shipTogether: false, lines: [line('x', 5, { a: 2, c: 4 })] });
    expect(plan.parts.map((p) => [p.sourceLocationId, p.quantity])).toEqual([
      ['a', 2],
      ['c', 3],
    ]);
    expect(plan.shipments).toHaveLength(2);
  });

  it('reports out of stock with the most that could be had', () => {
    const plan = allocate({ ...base, shipTogether: false, lines: [line('x', 5, { a: 1, c: 1 })] });
    expect(plan.problems).toEqual([{ lineId: 'x', code: 'out_of_stock', maxQuantity: 2 }]);
  });

  it('does not double-count stock shared by two lines', () => {
    const shared = { stockKey: 'same' };
    const plan = allocate({
      ...base,
      shipTogether: false,
      lines: [line('x', 2, { a: 3 }, shared), line('y', 2, { a: 3 }, shared)],
    });
    expect(plan.problems).toEqual([{ lineId: 'y', code: 'out_of_stock', maxQuantity: 1 }]);
  });

  it('ship together: one location that has everything', () => {
    const plan = allocate({
      ...base,
      shipTogether: true,
      lines: [line('x', 1, { a: 1, c: 1 }), line('y', 1, { b: 1, c: 1 })],
    });
    expect(plan.shipments).toEqual([
      expect.objectContaining({ key: 'courier:c', awaitingTransfer: false }),
    ]);
    expect(plan.transfers).toEqual([]);
  });

  it('ship together: consolidates at the hub covering most value via transfers', () => {
    const plan = allocate({
      ...base,
      shipTogether: true,
      lines: [
        line('x', 2, { a: 2 }, { unitValuePaise: 5000 }),
        line('y', 1, { b: 1 }, { unitValuePaise: 100 }),
      ],
    });
    expect(plan.shipments).toEqual([
      expect.objectContaining({
        key: 'own_delivery:a',
        awaitingTransfer: true,
        etaMinDays: 3,
        etaMaxDays: 4,
      }),
    ]);
    expect(plan.transfers).toEqual([
      {
        fromLocationId: 'b',
        toLocationId: 'a',
        parts: [{ lineId: 'y', skuId: 'sku-y', quantity: 1 }],
      },
    ]);
    expect(plan.parts.find((p) => p.lineId === 'y')).toMatchObject({
      sourceLocationId: 'b',
      shipmentKey: 'own_delivery:a',
    });
  });

  it('ship together falls back to problems when stock is short everywhere', () => {
    const plan = allocate({ ...base, shipTogether: true, lines: [line('x', 4, { a: 1, b: 1 })] });
    expect(plan.problems).toEqual([{ lineId: 'x', code: 'out_of_stock', maxQuantity: 2 }]);
  });

  it('flags delivery lines when nothing delivers to the pincode', () => {
    const plan = allocate({
      deliveryLocations: [],
      transferDays: 2,
      shipTogether: false,
      lines: [line('x', 1, {})],
    });
    expect(plan.problems).toEqual([{ lineId: 'x', code: 'not_deliverable', maxQuantity: 0 }]);
  });

  it('marks open box only on own-delivery shipments', () => {
    const plan = allocate({
      ...base,
      shipTogether: false,
      lines: [line('x', 1, { a: 1 }, { openBox: true }), line('y', 1, { c: 1 }, { openBox: true })],
    });
    expect(Object.fromEntries(plan.shipments.map((s) => [s.key, s.openBox]))).toEqual({
      'own_delivery:a': true,
      'courier:c': false,
    });
  });
});
