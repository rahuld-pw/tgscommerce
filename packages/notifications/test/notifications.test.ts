import { describe, expect, it } from 'vitest';
import {
  createExpoPush,
  createMsg91Sms,
  createMsg91WhatsApp,
  createNotifier,
  createResendEmail,
  redact,
  render,
  renderEmailHtml,
  templateVars,
  type OutMessage,
} from '../src';

type Call = { url: string; body: unknown; headers: Record<string, string> };

function mockHttp(status: number, json: unknown) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({
      url,
      body: JSON.parse(String(init.body)),
      headers: init.headers as Record<string, string>,
    });
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof globalThis.fetch;
  return { http: { fetch, timeoutMs: 1000 }, calls };
}

const msg = (over: Partial<OutMessage> = {}): OutMessage => ({
  id: 'n1',
  channel: 'sms',
  to: '+919876543210',
  body: 'Order GK-1 placed',
  templateId: 'flow-1',
  vars: [
    ['orderNo', 'GK-1'],
    ['amount', '₹100'],
  ],
  ...over,
});

describe('templates', () => {
  it('fills variables, leaves unknown ones empty, lists them in order', () => {
    expect(
      render('Hi {{ name }}, order {{orderNo}} {{x}}.', { name: 'Asha', orderNo: 'GK-1' }),
    ).toBe('Hi Asha, order GK-1 .');
    expect(templateVars('{{b}} {{a}} {{b}}')).toEqual(['b', 'a']);
  });
  it('escapes variables in HTML email and links https URLs', () => {
    const html = renderEmailHtml('Hello {{n}}\n\nSee https://x.example/o', { n: '<b>&' }, 'T');
    expect(html).toContain('Hello &lt;b&gt;&amp;');
    expect(html).toContain('<a href="https://x.example/o"');
  });
  it('lays out codes, facts, items and a button, and drops non-https links', () => {
    const html = renderEmailHtml('Hi', {}, 'Ready', {
      shopName: 'Shop & Co',
      code: { label: 'Your pickup code', value: '482913' },
      image: { src: 'javascript:alert(1)', alt: 'QR' },
      facts: [{ label: 'Store', value: '<North>' }],
      items: {
        title: 'In this parcel',
        heading: { item: 'Item', qty: 'Qty', amount: 'Amount' },
        rows: [{ name: 'Shirt', qty: 2, amount: 'Rs 700.00' }],
        total: { label: 'Order total', value: 'Rs 700.00' },
      },
      button: { href: 'https://shop.example/orders/1', label: 'View your order' },
    });
    expect(html).toContain('482913');
    expect(html).toContain('Shop &amp; Co');
    expect(html).toContain('&lt;North&gt;');
    expect(html).toContain('href="https://shop.example/orders/1"');
    expect(html).toContain('Rs 700.00');
    expect(html).not.toContain('javascript:');
  });
  it('redacts codes from error text', () => {
    expect(redact('bad body: your OTP is 482913', ['482913'])).toBe('bad body: your OTP is ******');
  });
});

describe('MSG91', () => {
  it('sends an SMS flow with vars by name', async () => {
    const { http, calls } = mockHttp(200, { type: 'success', message: 'req-1' });
    const r = await createMsg91Sms({ authKey: 'k', http }).send(msg());
    expect(r).toEqual({ ok: true, providerMessageId: 'req-1' });
    expect(calls[0]!.url).toBe('https://control.msg91.com/api/v5/flow');
    expect(calls[0]!.headers.authkey).toBe('k');
    expect(calls[0]!.body).toEqual({
      template_id: 'flow-1',
      short_url: '0',
      recipients: [{ mobiles: '919876543210', orderNo: 'GK-1', amount: '₹100' }],
    });
  });
  it('a missing DLT id or an API error is permanent; 5xx is retried', async () => {
    expect(await createMsg91Sms({ authKey: 'k' }).send(msg({ templateId: null }))).toMatchObject({
      ok: false,
      permanent: true,
    });
    const bad = mockHttp(200, { type: 'error', message: 'invalid template' });
    expect(await createMsg91Sms({ authKey: 'k', http: bad.http }).send(msg())).toMatchObject({
      ok: false,
      permanent: true,
    });
    const down = mockHttp(503, {});
    expect(await createMsg91Sms({ authKey: 'k', http: down.http }).send(msg())).toMatchObject({
      ok: false,
      permanent: false,
    });
  });
  it('sends WhatsApp templates with ordered body parameters', async () => {
    const { http, calls } = mockHttp(200, { status: 'success', request_id: 'w1' });
    const r = await createMsg91WhatsApp({
      authKey: 'k',
      whatsappNumber: '918000000000',
      http,
    }).send(msg({ channel: 'whatsapp', templateId: 'order_placed' }));
    expect(r).toMatchObject({ ok: true, providerMessageId: 'w1' });
    const tpl = (calls[0]!.body as { payload: { template: Record<string, unknown> } }).payload
      .template;
    expect(tpl.name).toBe('order_placed');
    expect(tpl.to_and_components).toEqual([
      {
        to: ['919876543210'],
        components: {
          body_1: { type: 'text', value: 'GK-1' },
          body_2: { type: 'text', value: '₹100' },
        },
      },
    ]);
  });
});

describe('email and push', () => {
  it('Resend gets the outbox id as idempotency key', async () => {
    const { http, calls } = mockHttp(200, { id: 'e1' });
    const r = await createResendEmail({ apiKey: 'rk', from: 'Store <no-reply@x>', http }).send(
      msg({ channel: 'email', to: 'a@b.c', subject: 'S', html: '<p>x</p>' }),
    );
    expect(r).toMatchObject({ ok: true, providerMessageId: 'e1' });
    expect(calls[0]!.headers['idempotency-key']).toBe('gk-n1');
    expect(calls[0]!.headers.authorization).toBe('Bearer rk');
  });
  it('Expo push reports dead tokens', async () => {
    const { http, calls } = mockHttp(200, {
      data: [
        { status: 'ok', id: 't1' },
        { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
      ],
    });
    const r = await createExpoPush({ http }).send(
      msg({
        channel: 'push',
        pushTokens: ['ExponentPushToken[a]', 'ExponentPushToken[b]'],
        data: { url: 'gurukulam://orders/GK-1' },
      }),
    );
    expect(r).toEqual({
      ok: true,
      providerMessageId: 't1',
      invalidTokens: ['ExponentPushToken[b]'],
    });
    expect((calls[0]!.body as unknown[]).length).toBe(2);
    const all = mockHttp(200, {
      data: [{ status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }],
    });
    expect(
      await createExpoPush({ http: all.http }).send(
        msg({ channel: 'push', pushTokens: ['ExponentPushToken[a]'] }),
      ),
    ).toMatchObject({ ok: false, permanent: true, invalidTokens: ['ExponentPushToken[a]'] });
  });
});

describe('createNotifier', () => {
  it('defaults to fake SMS/email/push and no WhatsApp', () => {
    const n = createNotifier({});
    expect(n.enabled.sort()).toEqual(['email', 'push', 'sms']);
    expect(n.sender('sms')!.provider).toBe('fake');
    expect(n.sender('whatsapp')).toBeUndefined();
  });
  it('requires credentials for real providers and rejects unknown names', () => {
    expect(() => createNotifier({ NOTIFY_SMS: 'msg91' })).toThrow(/MSG91_AUTH_KEY/);
    expect(() => createNotifier({ NOTIFY_EMAIL: 'resend', RESEND_API_KEY: 'x' })).toThrow(
      /EMAIL_FROM/,
    );
    expect(() => createNotifier({ NOTIFY_PUSH: 'pigeon' })).toThrow(/unknown/);
    const n = createNotifier({
      NOTIFY_SMS: 'none',
      NOTIFY_EMAIL: 'smtp',
      SMTP_URL: 'smtp://localhost:2525',
      EMAIL_FROM: 'a@b.c',
    });
    expect(n.enabled.sort()).toEqual(['email', 'push']);
    expect(n.sender('email')!.provider).toBe('smtp');
  });
  it('fake sender fails on demand', async () => {
    const s = createNotifier({}).sender('sms')!;
    expect(await s.send(msg({ to: 'fail' }))).toMatchObject({ ok: false, permanent: false });
    expect(await s.send(msg({ to: 'invalid' }))).toMatchObject({ ok: false, permanent: true });
    expect(await s.send(msg())).toMatchObject({ ok: true, providerMessageId: 'fake-n1' });
  });
});
