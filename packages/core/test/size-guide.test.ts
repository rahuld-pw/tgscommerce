import { describe, expect, it } from 'vitest';
import { monthsBetween, suggestSizes } from '../src/growth/size-guide';

const skus = ['22', '24', '26', '28'].map((size) => ({ id: `s${size}`, size, active: true }));
const now = new Date('2027-01-15T00:00:00Z');
const bought = (size: string, placedAt: string, sameProduct = true, productName = 'Shirt') => ({
  size,
  placedAt,
  sameProduct,
  productName,
});

describe('size guide (D-172)', () => {
  it('counts whole months', () => {
    expect(monthsBetween(new Date('2026-04-15'), now)).toBe(9);
    expect(monthsBetween(new Date('2026-04-16'), now)).toBe(8);
  });

  it('suggests the same size when recent, one up after 9 months', () => {
    expect(suggestSizes(skus, [bought('24', '2026-10-01T00:00:00Z')], { now })[0]).toMatchObject({
      size: '24',
      stepUp: false,
    });
    expect(suggestSizes(skus, [bought('24', '2026-03-01T00:00:00Z')], { now })[0]).toMatchObject({
      size: '26',
      fromSize: '24',
      stepUp: true,
    });
  });

  it('stays at the largest size, skips sizes no longer sold, and handles siblings', () => {
    expect(suggestSizes(skus, [bought('28', '2025-01-01T00:00:00Z')], { now })[0]!.size).toBe('28');
    const gap = skus.map((s) => (s.size === '26' ? { ...s, active: false } : s));
    expect(suggestSizes(gap, [bought('24', '2025-01-01T00:00:00Z')], { now })[0]!.size).toBe('28');
    const two = suggestSizes(
      skus,
      [bought('22', '2026-11-01T00:00:00Z'), bought('26', '2026-02-01T00:00:00Z')],
      { now },
    );
    expect(two.map((s) => s.size)).toEqual(['22', '28']);
    // A size this product does not come in is ignored.
    expect(suggestSizes(skus, [bought('XL', '2026-11-01T00:00:00Z')], { now })).toEqual([]);
  });

  it('prefers this product over others in the category', () => {
    const s = suggestSizes(
      skus,
      [
        bought('26', '2026-12-01T00:00:00Z', false, 'Trousers'),
        bought('22', '2026-11-01T00:00:00Z', true, 'Shirt'),
      ],
      { now, max: 1 },
    );
    expect(s).toEqual([expect.objectContaining({ size: '22', sameProduct: true })]);
  });
});
