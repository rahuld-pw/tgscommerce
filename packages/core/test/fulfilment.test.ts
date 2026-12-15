import { describe, expect, it } from 'vitest';
import {
  allowedBy,
  commitsStock,
  deriveOrderStatus,
  kitComponentValues,
  nextStatuses,
  TERMINAL,
  TRANSITIONS,
  unitsValue,
} from '../src';

describe('shipment state machine', () => {
  it('has no edges out of terminal states', () => {
    for (const mode of ['pickup', 'own_delivery', 'courier'] as const)
      for (const t of TERMINAL) expect(nextStatuses(mode, t)).toEqual([]);
  });

  it('every edge names who may take it', () => {
    for (const edges of Object.values(TRANSITIONS))
      for (const e of edges) expect(e.by.length).toBeGreaterThan(0);
  });

  it('lets customers cancel only before packing', () => {
    expect(allowedBy('own_delivery', 'confirmed', 'cancelled')).toContain('customer');
    expect(allowedBy('pickup', 'confirmed', 'cancelled')).toContain('customer');
    expect(allowedBy('own_delivery', 'packing', 'cancelled')).not.toContain('customer');
    expect(allowedBy('pickup', 'ready_for_pickup', 'cancelled')).not.toContain('customer');
  });

  it('only staff hand pickups over; only the system expires them', () => {
    expect(allowedBy('pickup', 'ready_for_pickup', 'delivered').sort()).toEqual(['admin', 'staff']);
    expect(allowedBy('pickup', 'ready_for_pickup', 'expired')).toEqual(['system']);
    expect(allowedBy('pickup', 'confirmed', 'delivered')).toEqual([]);
  });

  it('commits stock when the goods leave', () => {
    expect(commitsStock('pickup', 'delivered')).toBe(true);
    expect(commitsStock('pickup', 'ready_for_pickup')).toBe(false);
    expect(commitsStock('own_delivery', 'out_for_delivery')).toBe(true);
    expect(commitsStock('courier', 'picked_up_by_courier')).toBe(true);
    expect(commitsStock('courier', 'ready_to_ship')).toBe(false);
  });
});

describe('order status from shipments', () => {
  const d = deriveOrderStatus;
  it('covers the main cases', () => {
    expect(d([])).toBe('cancelled');
    expect(d([{ status: 'awaiting_transfer' }])).toBe('placed');
    expect(d([{ status: 'confirmed' }, { status: 'packing' }])).toBe('confirmed');
    expect(d([{ status: 'ready_for_pickup' }])).toBe('shipped');
    expect(d([{ status: 'out_for_delivery' }, { status: 'confirmed' }])).toBe('partially_shipped');
    expect(d([{ status: 'delivered' }, { status: 'packing' }])).toBe('partially_delivered');
    expect(d([{ status: 'delivered' }, { status: 'cancelled' }])).toBe('delivered');
    expect(d([{ status: 'cancelled' }, { status: 'expired' }])).toBe('cancelled');
    expect(d([{ status: 'rejected_at_door' }])).toBe('cancelled');
    expect(d([{ status: 'delivered', fullyReturned: true }])).toBe('returned');
    expect(d([{ status: 'delivered', fullyReturned: true }, { status: 'delivered' }])).toBe(
      'delivered',
    );
  });
});

describe('refund maths', () => {
  it('refunding units one by one equals refunding them together', () => {
    const total = 1001;
    let sum = 0;
    for (let i = 0; i < 3; i++) sum += unitsValue(total, 3, i, 1);
    expect(sum).toBe(total);
    expect(unitsValue(total, 3, 0, 3)).toBe(total);
    expect(unitsValue(total, 3, 0, 1)).toBe(333);
    expect(unitsValue(total, 3, 2, 5)).toBe(total - 667);
    expect(unitsValue(total, 0, 0, 1)).toBe(0);
  });

  it('splits a kit line over selected components by price × quantity, exactly', () => {
    const v = kitComponentValues(10_000, [
      { skuId: 'a', quantity: 2, selected: true, unitPricePaise: 3000 },
      { skuId: 'b', quantity: 1, selected: true, unitPricePaise: 6000 },
      { skuId: 'c', quantity: 1, selected: false, unitPricePaise: 9999 },
    ]);
    expect(Object.fromEntries(v)).toEqual({ a: 5000, b: 5000 });
    const z = kitComponentValues(101, [
      { skuId: 'a', quantity: 1, selected: true, unitPricePaise: 0 },
      { skuId: 'b', quantity: 1, selected: true, unitPricePaise: 0 },
    ]);
    expect([...z.values()].reduce((x, y) => x + y, 0)).toBe(101);
  });
});
