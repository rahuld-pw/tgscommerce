import { describe, expect, it } from 'vitest';
import { code128Svg, code128Values, code128Widths, PATTERNS, STOP } from '../lib/code128';

describe('Code 128 B (D-173)', () => {
  it('has 106 distinct 11-module patterns and a 13-module stop', () => {
    expect(PATTERNS).toHaveLength(106);
    expect(new Set(PATTERNS).size).toBe(106);
    for (const p of PATTERNS) expect([...p].reduce((a, c) => a + Number(c), 0)).toBe(11);
    expect([...STOP].reduce((a, c) => a + Number(c), 0)).toBe(13);
  });

  it('computes the checksum', () => {
    // (104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7) mod 103 = 879 mod 103 = 55.
    expect(code128Values('PJJ123C')).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55]);
  });

  it('draws bars for a SKU code', () => {
    const w = code128Widths('SHIRT-22');
    expect(w.reduce((a, b) => a + b, 0)).toBe(11 * (8 + 2) + 13);
    const svg = code128Svg('SHIRT-22');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(() => code128Values('ä')).toThrow();
  });
});
