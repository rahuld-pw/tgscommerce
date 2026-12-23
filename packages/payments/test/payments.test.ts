import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  createFakeProvider,
  createRazorpayProvider,
  fakeCheckoutSignature,
  fakeSign,
  parseRazorpayEvent,
  razorpayMode,
} from '../src';

const hmac = (k: string, d: string) => createHmac('sha256', k).update(d).digest('hex');

describe('razorpay adapter', () => {
  const cfg = { keyId: 'rzp_test_x', keySecret: 'secret', webhookSecret: 'whsec' };

  it('verifies checkout signatures as order_id|payment_id', () => {
    const p = createRazorpayProvider(cfg);
    const sig = hmac('secret', 'order_1|pay_1');
    expect(p.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: sig })).toBe(true);
    expect(p.verifyCheckout({ orderId: 'order_2', paymentId: 'pay_1', signature: sig })).toBe(
      false,
    );
    expect(p.verifyCheckout({ orderId: 'order_1', paymentId: 'pay_1', signature: 'zz' })).toBe(
      false,
    );
  });

  it('verifies webhook signatures over the raw body', () => {
    const p = createRazorpayProvider(cfg);
    const body = '{"event":"payment.captured"}';
    expect(p.verifyWebhook(body, hmac('whsec', body))).toBe(true);
    expect(p.verifyWebhook(body + ' ', hmac('whsec', body))).toBe(false);
    expect(p.verifyWebhook(body, null)).toBe(false);
  });

  it('creates orders with basic auth and checks the amount', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { amount: number };
      return new Response(JSON.stringify({ id: 'order_9', amount: body.amount, currency: 'INR' }));
    });
    const p = createRazorpayProvider({ ...cfg, fetch: fetchMock as unknown as typeof fetch });
    const o = await p.createOrder({ amountPaise: 12345, receipt: 'r1' });
    expect(o).toEqual({ id: 'order_9', amountPaise: 12345, currency: 'INR' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.razorpay.com/v1/orders');
    expect((init?.headers as Record<string, string>).authorization).toBe(
      'Basic ' + Buffer.from('rzp_test_x:secret').toString('base64'),
    );
  });

  it('maps provider errors', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'nope' } }),
          {
            status: 400,
          },
        ),
    );
    const p = createRazorpayProvider({ ...cfg, fetch: fetchMock as unknown as typeof fetch });
    await expect(p.createOrder({ amountPaise: 500, receipt: 'r' })).rejects.toThrow('nope');
    await expect(p.createOrder({ amountPaise: 50, receipt: 'r' })).rejects.toThrow('at least');
  });
});

describe('webhook parsing', () => {
  it('reads payment events', () => {
    const body = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 999, method: 'upi' } },
      },
    });
    expect(parseRazorpayEvent(body, 'evt_1')).toMatchObject({
      eventId: 'evt_1',
      type: 'payment.captured',
      providerOrderId: 'order_1',
      providerPaymentId: 'pay_1',
      amountPaise: 999,
      method: 'upi',
    });
  });

  it('falls back to a body hash for the event id and marks unknown events', () => {
    const e = parseRazorpayEvent('{"event":"settlement.processed"}', null);
    expect(e.type).toBe('other');
    expect(e.eventId).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe('fake adapter', () => {
  it('round-trips checkout and webhook signatures', async () => {
    const p = createFakeProvider({ secret: 's3cret' });
    const o = await p.createOrder({ amountPaise: 1000, receipt: 'x' });
    expect(o.id).toMatch(/^fake_order_/);
    const sig = fakeCheckoutSignature('s3cret', o.id, 'pay_x');
    expect(p.verifyCheckout({ orderId: o.id, paymentId: 'pay_x', signature: sig })).toBe(true);
    expect(p.verifyCheckout({ orderId: o.id, paymentId: 'pay_y', signature: sig })).toBe(false);
    const body = '{"event":"payment.failed"}';
    expect(p.verifyWebhook(body, fakeSign('s3cret', body))).toBe(true);
    expect(p.verifyWebhook(body, fakeSign('other', body))).toBe(false);
  });
});

describe('razorpay key check and mode (D-152)', () => {
  const cfg = { keyId: 'rzp_test_abc123', keySecret: 's3cret', webhookSecret: 'wh' };

  it('reads the mode from the key id', () => {
    expect(razorpayMode('rzp_test_abc123')).toBe('test');
    expect(razorpayMode(' rzp_live_XYZ9 ')).toBe('live');
    expect(razorpayMode('abc')).toBeNull();
    expect(razorpayMode(undefined)).toBeNull();
  });

  it('checkKeys makes one authenticated GET and passes on 200', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const p = createRazorpayProvider({
      ...cfg,
      fetch: (async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return new Response('{"items":[]}', { status: 200 });
      }) as typeof fetch,
    });
    await p.checkKeys!();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.razorpay.com/v1/orders?count=1');
    expect(calls[0]!.init?.method ?? 'GET').toBe('GET');
    const auth = (calls[0]!.init?.headers as Record<string, string>).authorization;
    expect(auth).toBe('Basic ' + Buffer.from('rzp_test_abc123:s3cret').toString('base64'));
  });

  it('checkKeys throws the provider message on 401', async () => {
    const p = createRazorpayProvider({
      ...cfg,
      fetch: (async () =>
        new Response(
          JSON.stringify({
            error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' },
          }),
          { status: 401 },
        )) as unknown as typeof fetch,
    });
    await expect(p.checkKeys!()).rejects.toThrow('Authentication failed');
  });

  it('lists payments page by page in the time range (D-161)', async () => {
    const urls: string[] = [];
    const page = (n: number, start: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `pay_${start + i}`,
        order_id: `order_${start + i}`,
        amount: 10000,
        amount_refunded: i === 0 ? 2500 : 0,
        status: i === 0 ? 'refunded' : 'captured',
        method: 'upi',
        created_at: 1_798_000_000,
      }));
    const p = createRazorpayProvider({
      ...cfg,
      fetch: (async (url: string) => {
        urls.push(url);
        const skip = Number(new URL(url).searchParams.get('skip'));
        return new Response(JSON.stringify({ items: skip === 0 ? page(100, 0) : page(3, 100) }), {
          status: 200,
        });
      }) as unknown as typeof fetch,
    });
    const rows = await p.listPayments!({
      from: new Date('2026-12-21T18:30:00Z'),
      to: new Date('2026-12-22T18:30:00Z'),
    });
    expect(rows).toHaveLength(103);
    expect(rows[0]).toMatchObject({
      id: 'pay_0',
      orderId: 'order_0',
      amountPaise: 10000,
      amountRefundedPaise: 2500,
      status: 'refunded',
    });
    expect(urls).toEqual([
      'https://api.razorpay.com/v1/payments?from=1797877800&to=1797964200&count=100&skip=0',
      'https://api.razorpay.com/v1/payments?from=1797877800&to=1797964200&count=100&skip=100',
    ]);
  });

  it('the fake provider has no key check', () => {
    expect(createFakeProvider({ secret: 'x' }).checkKeys).toBeUndefined();
    // Nor a payment list: the daily check then compares only our own records.
    expect(createFakeProvider({ secret: 'x' }).listPayments).toBeUndefined();
  });
});
