import { describe, expect, it } from 'vitest';
import { cssVariables } from '../src';

describe('cssVariables', () => {
  it('flattens nested colours', () => {
    const vars = cssVariables();
    expect(vars['--gk-brand-500']).toBe('#ea7a12');
    expect(vars['--gk-danger']).toBe('#b91c1c');
    expect(vars['--gk-radius-md']).toBe('12px');
  });
});
