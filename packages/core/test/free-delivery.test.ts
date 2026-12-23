import { describe, expect, it } from 'vitest';
import { type CartQuote, freeDeliveryHint } from '../src';

type Ship = CartQuote['shipments'][number];
const ship = (o: Partial<Ship>): Ship =>
  ({
    key: 'k',
    mode: 'own_delivery',
    merchandisePaise: 35_000,
    freeAbovePaise: 49_900,
    chargedPaise: 4000,
    ...o,
  }) as Ship;
const q = (shipments: Ship[]) => ({ shipments }) as unknown as CartQuote;

describe('freeDeliveryHint (D-153)', () => {
  it('reports the remaining amount and the fee saved', () => {
    expect(freeDeliveryHint(q([ship({})]))).toEqual({
      thresholdPaise: 49_900,
      merchandisePaise: 35_000,
      remainingPaise: 14_900,
      feePaise: 4000,
    });
  });
  it('picks the delivery closest to its threshold', () => {
    const h = freeDeliveryHint(
      q([
        ship({ key: 'a', mode: 'courier', merchandisePaise: 10_000, freeAbovePaise: 99_900 }),
        ship({ key: 'b' }),
      ]),
    );
    expect(h?.remainingPaise).toBe(14_900);
  });
  it('nothing for pickup, free or coupon-waived deliveries, or no quote', () => {
    expect(freeDeliveryHint(q([ship({ mode: 'pickup' })]))).toBeNull();
    expect(freeDeliveryHint(q([ship({ freeAbovePaise: null })]))).toBeNull();
    expect(freeDeliveryHint(q([ship({ chargedPaise: 0 })]))).toBeNull();
    expect(freeDeliveryHint(null)).toBeNull();
  });
});
