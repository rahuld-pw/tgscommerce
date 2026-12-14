import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colors, radii } from '@gk/ui-tokens';

/** globals.css @theme must mirror packages/ui-tokens so web and mobile look the same. */
describe('design tokens', () => {
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  it('every colour token appears in the Tailwind theme', () => {
    for (const [name, value] of Object.entries(colors)) {
      if (typeof value === 'string') expect(css).toContain(`--color-${name}: ${value};`);
      else
        for (const [shade, hex] of Object.entries(value))
          expect(css).toContain(`--color-${name}-${shade}: ${hex};`);
    }
  });
  it('radii match', () => {
    for (const [k, v] of Object.entries(radii))
      if (k !== 'full') expect(css).toContain(`--radius-${k}: ${v};`);
  });
});
