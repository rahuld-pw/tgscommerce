import { describe, expect, it } from 'vitest';
import { parseServerEnv, phoneSchema, pincodeSchema } from '../src';

describe('phoneSchema', () => {
  it.each(['9876543210', '+919876543210', '09876543210', '98765 43210', '919876543210'])(
    'normalises %s',
    (input) => expect(phoneSchema.parse(input)).toBe('+919876543210'),
  );
  it.each(['12345', '5876543210', '+14155550100', 'abcdefghij'])('rejects %s', (input) => {
    expect(phoneSchema.safeParse(input).success).toBe(false);
  });
});

describe('pincodeSchema', () => {
  it('accepts valid and rejects invalid', () => {
    expect(pincodeSchema.parse('560001')).toBe('560001');
    expect(pincodeSchema.safeParse('060001').success).toBe(false);
    expect(pincodeSchema.safeParse('56001').success).toBe(false);
  });
});

describe('parseServerEnv', () => {
  const base = {
    DATABASE_URL: 'postgres://x',
    SESSION_SECRET: 'x'.repeat(32),
    CODE_PEPPER: 'y'.repeat(32),
    CRON_SECRET: 'z'.repeat(16),
  };
  it('applies defaults', () => {
    expect(parseServerEnv(base).AUTH_PROVIDER).toBe('fake');
  });
  it('requires supabase keys when supabase is selected', () => {
    expect(() => parseServerEnv({ ...base, AUTH_PROVIDER: 'supabase' })).toThrow(/SUPABASE_URL/);
  });
  it('refuses fake auth in production', () => {
    expect(() => parseServerEnv({ ...base, NODE_ENV: 'production' })).toThrow(/fake auth/);
  });
});
