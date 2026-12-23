import { describe, expect, it } from 'vitest';
import { groupByWindow, windowText } from '../lib/logic';

describe('delivery windows (D-165)', () => {
  it('labels and groups drops by window', () => {
    const a = {
      id: 'a',
      deliverySlotStart: '2027-05-11T03:30:00.000Z',
      deliverySlotEnd: '2027-05-11T06:30:00.000Z',
    };
    const b = { id: 'b', deliverySlotStart: null, deliverySlotEnd: null };
    const c = { ...a, id: 'c' };
    expect(windowText(a.deliverySlotStart, a.deliverySlotEnd)).toBe('11 May · 09:00–12:00');
    expect(groupByWindow([a, c, b]).map((g) => [g.label, g.drops.map((d) => d.id)])).toEqual([
      ['11 May · 09:00–12:00', ['a', 'c']],
      [null, ['b']],
    ]);
  });
});
