import { describe, expect, it } from 'vitest';
import { scrubEvent, scrubUrl } from '../src/scrub';

describe('scrubEvent', () => {
  it('drops cookies, auth headers, bodies and personal data', () => {
    const e = scrubEvent({
      request: {
        url: 'https://shop.test/auth/handoff?code=123456&next=/orders',
        query_string: 'code=123456&next=/orders',
        cookies: { gk_session: 'x' },
        headers: { Authorization: 'Bearer t', cookie: 'a=b', 'X-Cart-Token': 'c', accept: '*/*' },
        data: { phone: '+919900000001' },
      },
      user: { id: 'u1', email: 'a@b.test', ip_address: '1.2.3.4' },
      breadcrumbs: [{ data: { url: '/api/v1/x?token=abc' } }],
    });
    expect(e.request).toEqual({
      url: 'https://shop.test/auth/handoff?code=[redacted]&next=/orders',
      query_string: 'code=[redacted]&next=/orders',
      headers: { accept: '*/*' },
    });
    expect(e.user).toEqual({ id: 'u1' });
    expect(e.breadcrumbs![0]!.data!.url).toBe('/api/v1/x?token=[redacted]');
  });

  it('leaves harmless URLs alone', () => {
    expect(scrubUrl('/c/books?page=2&sort=price_asc')).toBe('/c/books?page=2&sort=price_asc');
    expect(scrubUrl('/checkout?razorpay_signature=s&x=1')).toBe(
      '/checkout?razorpay_signature=[redacted]&x=1',
    );
  });
});
