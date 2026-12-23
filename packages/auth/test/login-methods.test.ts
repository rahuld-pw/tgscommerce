import { describe, expect, it } from 'vitest';
import { customerLoginMethods, phoneLoginReady } from '../src/login-methods';

describe('customer login methods (D-166)', () => {
  it('offers phone codes only when SMS can be sent', () => {
    const app = { authProvider: 'app' as const };
    expect(customerLoginMethods('both', { ...app, smsLinked: false })).toBe('email');
    expect(customerLoginMethods('phone', { ...app, smsLinked: false })).toBe('email');
    expect(customerLoginMethods('both', { ...app, smsLinked: true })).toBe('both');
    expect(customerLoginMethods('phone', { ...app, smsLinked: true })).toBe('phone');
    expect(customerLoginMethods('email', { ...app, smsLinked: true })).toBe('email');
    // Supabase sends its own SMS; the fake provider uses fixed test codes.
    expect(customerLoginMethods('both', { authProvider: 'supabase', smsLinked: false })).toBe(
      'both',
    );
    expect(phoneLoginReady({ authProvider: 'fake', smsLinked: false })).toBe(true);
    expect(phoneLoginReady({ authProvider: 'app', smsLinked: false })).toBe(false);
  });
});
