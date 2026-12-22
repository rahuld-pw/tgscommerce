import { describe, expect, it } from 'vitest';
import {
  formatInr,
  KitConfigError,
  mulDiv,
  percentOf,
  priceKit,
  type KitComponentInput,
} from '../src';

const comp = (
  id: string,
  price: number,
  qty = 1,
  optional = false,
  mrp = price,
): KitComponentInput => ({
  componentSkuId: id,
  unitPricePaise: price,
  unitMrpPaise: mrp,
  quantity: qty,
  optional,
});

describe('money helpers', () => {
  it('rounds half up', () => {
    expect(mulDiv(5, 1, 2)).toBe(3);
    expect(mulDiv(4, 1, 3)).toBe(1);
    expect(percentOf(12345, 500)).toBe(617); // 617.25
    expect(percentOf(12350, 500)).toBe(618); // 617.5 → 618
  });
  it('formats INR', () => {
    expect(formatInr(115000)).toBe('₹1,150');
    expect(formatInr(5550)).toBe('₹55.50');
  });
});

describe('priceKit: components minus discount', () => {
  const components = [
    comp('book', 22000),
    comp('notes', 5500, 6),
    comp('atlas', 27900, 1, true, 29900),
  ];

  it('applies a percent discount to the component total', () => {
    const r = priceKit({
      pricingMode: 'components_minus_discount',
      discount: { type: 'percent', value: 500 },
      components,
    });
    // 22000 + 33000 + 27900 = 82900; 5% = 4145
    expect(r.selectedComponentsPaise).toBe(82900);
    expect(r.pricePaise).toBe(78755);
    expect(r.mrpPaise).toBe(84900);
    expect(r.deselectionCreditPaise).toBe(0);
  });

  it('recalculates when an optional component is removed', () => {
    const r = priceKit({
      pricingMode: 'components_minus_discount',
      discount: { type: 'percent', value: 500 },
      components,
      deselectedComponentIds: ['atlas'],
    });
    // 55000 − 2750 = 52250
    expect(r.pricePaise).toBe(52250);
    expect(r.deselectionCreditPaise).toBe(78755 - 52250);
    expect(r.selectedComponentIds).toEqual(['book', 'notes']);
  });

  it('caps a flat discount at the component total', () => {
    const r = priceKit({
      pricingMode: 'components_minus_discount',
      discount: { type: 'flat', value: 999999 },
      components: [comp('a', 100)],
    });
    expect(r.pricePaise).toBe(0);
  });

  it('works without a discount', () => {
    expect(priceKit({ pricingMode: 'components_minus_discount', components }).pricePaise).toBe(
      82900,
    );
  });
});

describe('priceKit: fixed price', () => {
  const components = [comp('a', 30000), comp('b', 10000, 2), comp('eraser', 2500, 1, true)];
  // full value = 30000 + 20000 + 2500 = 52500

  it('charges the fixed price when nothing is removed', () => {
    const r = priceKit({ pricingMode: 'fixed', fixedPricePaise: 42000, components });
    expect(r.pricePaise).toBe(42000);
    expect(r.mrpPaise).toBe(52500);
  });

  it('reduces the price proportionally for a removed optional component', () => {
    const r = priceKit({
      pricingMode: 'fixed',
      fixedPricePaise: 42000,
      components,
      deselectedComponentIds: ['eraser'],
    });
    // credit = 2500 × 42000 / 52500 = 2000
    expect(r.deselectionCreditPaise).toBe(2000);
    expect(r.pricePaise).toBe(40000);
  });

  it('requires a fixed price', () => {
    expect(() => priceKit({ pricingMode: 'fixed', components })).toThrow(KitConfigError);
  });
});

describe('priceKit: validation', () => {
  it('refuses to remove a mandatory component', () => {
    expect(() =>
      priceKit({
        pricingMode: 'components_minus_discount',
        components: [comp('a', 1), comp('b', 1)],
        deselectedComponentIds: ['a'],
      }),
    ).toThrow(expect.objectContaining({ code: 'component_not_optional', componentSkuId: 'a' }));
  });
  it('refuses unknown components', () => {
    expect(() =>
      priceKit({
        pricingMode: 'components_minus_discount',
        components: [comp('a', 1)],
        deselectedComponentIds: ['zzz'],
      }),
    ).toThrow(expect.objectContaining({ code: 'unknown_component' }));
  });
  it('refuses an empty kit', () => {
    expect(() =>
      priceKit({
        pricingMode: 'components_minus_discount',
        components: [comp('a', 1, 1, true)],
        deselectedComponentIds: ['a'],
      }),
    ).toThrow(expect.objectContaining({ code: 'empty_kit' }));
  });
  it('prices a packed kit (no components) at its fixed price', () => {
    const p = priceKit({ pricingMode: 'fixed', fixedPricePaise: 125_000, components: [] });
    expect(p).toMatchObject({ pricePaise: 125_000, mrpPaise: 125_000, selectedComponentIds: [] });
    expect(() => priceKit({ pricingMode: 'components_minus_discount', components: [] })).toThrow(
      expect.objectContaining({ code: 'empty_kit' }),
    );
  });
  it('rejects fractional paise', () => {
    expect(() =>
      priceKit({ pricingMode: 'components_minus_discount', components: [comp('a', 10.5)] }),
    ).toThrow(RangeError);
  });
});
