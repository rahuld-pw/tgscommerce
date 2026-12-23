import { describe, expect, it } from 'vitest';
import { isUpiVpa, upiPayUri } from '../src';

describe('UPI pay link (D-155)', () => {
  it('checks UPI ids', () => {
    expect(isUpiVpa('gurukulam.store@okhdfcbank')).toBe(true);
    expect(isUpiVpa('9900000001@ybl')).toBe(true);
    expect(isUpiVpa('no-at-sign')).toBe(false);
    expect(isUpiVpa('a@1bank')).toBe(false);
    expect(isUpiVpa('')).toBe(false);
  });
  it('builds a upi://pay link with rupees and encoded text', () => {
    expect(
      upiPayUri({
        vpa: 'shop@okicici',
        payeeName: 'Gurukulam Store',
        amountPaise: 123_405,
        note: 'Order GK-261223-00012',
        reference: 'SH/2612/0001',
      }),
    ).toBe(
      'upi://pay?pa=shop%40okicici&pn=Gurukulam%20Store&am=1234.05&cu=INR&tn=Order%20GK-261223-00012&tr=SH26120001',
    );
  });
  it('refuses a bad id or amount', () => {
    expect(() => upiPayUri({ vpa: 'x', payeeName: '', amountPaise: 100, note: '' })).toThrow();
    expect(() =>
      upiPayUri({ vpa: 'shop@okicici', payeeName: '', amountPaise: 0, note: '' }),
    ).toThrow();
  });
});
