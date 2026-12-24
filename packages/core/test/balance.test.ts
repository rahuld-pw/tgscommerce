import { describe, expect, it } from 'vitest';
import { type BalanceStockRow, needOf, planBalance, surplusOf } from '../src/inventory/balance';

const o = { lookbackDays: 28, targetDays: 21, minKeep: 2 };
const row = (p: Partial<BalanceStockRow>): BalanceStockRow => ({
  skuId: 'a',
  locationId: 'n',
  city: 'Bengaluru',
  free: 0,
  sold: 0,
  backorder: 0,
  incoming: 0,
  ...p,
});

describe('stock balancing planner (D-175)', () => {
  it('needs and surplus', () => {
    // 28 sold in 28 days = 1/day; target 21 days.
    expect(needOf(row({ free: 5, sold: 28 }), o)).toBe(16);
    expect(needOf(row({ free: 5, sold: 28, incoming: 10 }), o)).toBe(6);
    expect(needOf(row({ free: 0, sold: 0, backorder: 3 }), o)).toBe(3);
    expect(surplusOf(row({ free: 30, sold: 0 }), o)).toBe(28);
    expect(surplusOf(row({ free: 30, sold: 28 }), o)).toBe(9);
    expect(surplusOf(row({ free: 30, backorder: 1 }), o)).toBe(0);
  });

  it('moves from a slow store to a fast one in the same city, never across cities', () => {
    const moves = planBalance(
      [
        row({ locationId: 'south', free: 40, sold: 4 }), // keeps 3 (cover) → spare 37
        row({ locationId: 'north', free: 2, sold: 56 }), // needs 42 - 2 = 40
        row({ locationId: 'mysuru', city: 'Mysuru', free: 50, sold: 0 }),
      ],
      o,
    );
    expect(moves).toEqual([
      {
        skuId: 'a',
        fromLocationId: 'south',
        toLocationId: 'north',
        quantity: 37,
        reason: 'low_cover',
      },
    ]);
  });

  it('serves back-orders first and splits across senders', () => {
    const moves = planBalance(
      [
        row({ locationId: 'a1', free: 6 }),
        row({ locationId: 'a2', free: 5 }),
        row({ locationId: 'b', free: 0, sold: 28, backorder: 4 }), // 21 + 4 = 25
        row({ locationId: 'c', free: 0, sold: 14 }), // 11, but nothing left
      ],
      o,
    );
    expect(moves.map((m) => [m.fromLocationId, m.toLocationId, m.quantity, m.reason])).toEqual([
      ['a1', 'b', 4, 'backorder'],
      ['a2', 'b', 3, 'backorder'],
    ]);
  });
});
