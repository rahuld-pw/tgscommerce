import { describe, expect, it } from 'vitest';
import { format, getMessages } from '../src';

describe('i18n', () => {
  it('falls back to English for unknown locales', () => {
    expect(getMessages('xx').app.name).toBe('Gurukulam Store');
  });
  it('formats placeholders', () => {
    expect(
      format('Delivering to {pincode}, {city}', { pincode: '560001', city: 'Bengaluru' }),
    ).toBe('Delivering to 560001, Bengaluru');
    expect(format('Hi {name}')).toBe('Hi {name}');
  });
});
