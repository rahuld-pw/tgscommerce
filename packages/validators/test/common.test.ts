import { describe, expect, it } from 'vitest';
import { optionalHsnSchema, parseServerEnv, phoneSchema, pincodeSchema, slugify } from '../src';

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
  it('defaults to fake payments and requires Razorpay keys when selected', () => {
    expect(parseServerEnv(base).PAYMENTS_PROVIDER).toBe('fake');
    expect(() => parseServerEnv({ ...base, PAYMENTS_PROVIDER: 'razorpay' })).toThrow(
      /RAZORPAY_KEY_ID: required when PAYMENTS_PROVIDER=razorpay/,
    );
    const keys = {
      RAZORPAY_KEY_ID: 'rzp_test_x',
      RAZORPAY_KEY_SECRET: 's',
      RAZORPAY_WEBHOOK_SECRET: 'w',
    };
    expect(
      parseServerEnv({ ...base, PAYMENTS_PROVIDER: 'razorpay', ...keys }).RAZORPAY_KEY_ID,
    ).toBe('rzp_test_x');
  });
  it('refuses fake payments in production', () => {
    const prod = {
      ...base,
      NODE_ENV: 'production',
      AUTH_PROVIDER: 'supabase',
      SUPABASE_URL: 'https://x.supabase.co',
      SUPABASE_ANON_KEY: 'a',
      SUPABASE_SERVICE_ROLE_KEY: 'b',
    };
    expect(() => parseServerEnv(prod)).toThrow(/PAYMENTS_PROVIDER/);
    expect(
      parseServerEnv({ ...prod, FAKE_AUTH_ALLOW_IN_PRODUCTION: 'true' }).PAYMENTS_PROVIDER,
    ).toBe('fake');
  });
});

describe('slugify', () => {
  it('makes URL slugs from names', () => {
    expect(slugify('Class 5 – Maths & EVS')).toBe('class-5-maths-and-evs');
    expect(slugify('  Café   Notebooks!! ')).toBe('cafe-notebooks');
    expect(slugify('नमस्ते')).toBe('');
    expect(slugify('a'.repeat(100)).length).toBe(80);
  });
});

describe('optionalHsnSchema (D-184)', () => {
  it('takes blank as no HSN and still checks a given one', () => {
    expect(optionalHsnSchema.parse('')).toBeNull();
    expect(optionalHsnSchema.parse('  ')).toBeNull();
    expect(optionalHsnSchema.parse(undefined)).toBeUndefined();
    expect(optionalHsnSchema.parse(' 4901 ')).toBe('4901');
    expect(optionalHsnSchema.safeParse('49A1').success).toBe(false);
  });
});
