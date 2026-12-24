import { describe, expect, it } from 'vitest';
import { e164India } from '../src/checkout/contact';

describe('e164India', () => {
  it('normalises Indian mobile numbers', () => {
    expect(e164India('9876543210')).toBe('+919876543210');
    expect(e164India('+91 98765 43210')).toBe('+919876543210');
    expect(e164India('919876543210')).toBe('+919876543210');
    expect(e164India('09876543210')).toBe('+919876543210');
  });
  it('drops what is not a mobile number', () => {
    expect(e164India(null)).toBeNull();
    expect(e164India('')).toBeNull();
    expect(e164India('12345')).toBeNull();
    expect(e164India('5876543210')).toBeNull();
  });
});
