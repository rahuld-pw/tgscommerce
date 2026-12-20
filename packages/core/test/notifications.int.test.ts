import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import type { Channel, ChannelSender, Notifier, OutMessage, SendResult } from '@gk/notifications';
import { createFakeProvider, fakeCheckoutSignature } from '@gk/payments';
import {
  addToCart,
  encryptCode,
  enqueueNotices,
  type FulfilmentDeps,
  hashCode,
  MAX_ATTEMPTS,
  sendOutbox,
  startCheckout,
  verifyCheckoutCallback,
  viewCart,
} from '../src';
import { db, handle, setStock, sku, WED_10AM } from './helpers';

const PAY_SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const APP_URL = 'https://shop.example.test';
let deps: FulfilmentDeps;

/** Scriptable senders: record every message; `next` decides the result per channel. */
const sent: OutMessage[] = [];
const next: Partial<Record<Channel, (m: OutMessage) => SendResult>> = {};
function sender(channel: Channel): ChannelSender {
  return {
    channel,
    provider: 'test',
    async send(m) {
      sent.push(m);
      return next[channel]?.(m) ?? { ok: true, providerMessageId: `t-${m.id}` };
    },
  };
}
const notifier: Notifier = {
  sender: (c) => (c === 'whatsapp' && offline.whatsapp ? undefined : sender(c)),
  enabled: ['sms', 'whatsapp', 'email', 'push'],
};
const offline = { whatsapp: false };

let clock = new Date('2030-01-01T00:00:00Z');
const tick = (min: number) => (clock = new Date(clock.getTime() + min * 60_000));
const send = () =>
  sendOutbox(db, { notifier, pepper: PEPPER, appUrl: APP_URL, now: clock, limit: 1000 });

async function user(opts: {
  email?: string;
  whatsapp?: boolean;
  marketing?: boolean;
  emailUpdates?: boolean;
  push?: string[];
}) {
  const id = randomUUID();
  const phone = `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({
    id,
    phone,
    fullName: 'Meera Iyer',
    email: opts.email ?? null,
    whatsappConsent: !!opts.whatsapp,
    marketingSmsConsent: !!opts.marketing,
    emailUpdates: opts.emailUpdates ?? true,
  });
  for (const token of opts.push ?? [])
    await db.insert(schema.pushTokens).values({ userId: id, token, platform: 'android' });
  return { id, phone };
}

async function rows(userId: string) {
  return db
    .select()
    .from(schema.notifications)
    .where(sql`${schema.notifications.userId} = ${userId}`)
    .orderBy(schema.notifications.channel);
}

beforeAll(async () => {
  deps = { db, payments: createFakeProvider({ secret: PAY_SECRET }), pepper: PEPPER };
  await setStock('crayons-24', { 'cwh-blr': 50 });
  // Drain whatever earlier suites queued so these tests only see their own rows.
  await db.execute(sql`update notifications set status = 'skipped' where status = 'queued'`);
});
afterAll(() => handle.close());
beforeEach(() => {
  sent.length = 0;
  for (const k of Object.keys(next)) delete next[k as Channel];
  offline.whatsapp = false;
});

describe('enqueue fan-out and consent', () => {
  it('queues SMS always, WhatsApp only with consent, email when present, push with a device', async () => {
    const all = await user({ email: 'meera@example.test', whatsapp: true, push: ['ExpoTok[a]'] });
    const smsOnly = await user({});
    const noEmail = await user({ email: 'off@example.test', emailUpdates: false });
    await db.transaction(async (tx) => {
      await enqueueNotices(tx, [
        {
          userId: all.id,
          templateKey: 'order.placed',
          payload: { orderNo: 'GK-T1', totalPaise: 12345 },
        },
        {
          userId: smsOnly.id,
          templateKey: 'order.placed',
          payload: { orderNo: 'GK-T2', totalPaise: 100 },
        },
        {
          userId: noEmail.id,
          templateKey: 'order.placed',
          payload: { orderNo: 'GK-T3', totalPaise: 100 },
        },
      ]);
    });
    expect((await rows(all.id)).map((r) => r.channel)).toEqual([
      'sms',
      'whatsapp',
      'email',
      'push',
    ]);
    expect((await rows(smsOnly.id)).map((r) => r.channel)).toEqual(['sms']);
    expect((await rows(noEmail.id)).map((r) => r.channel)).toEqual(['sms']);
    const push = (await rows(all.id)).find((r) => r.channel === 'push')!;
    expect(push.toAddress).toBe(`user:${all.id}`);
  });

  it('uses the given phone over the profile, and never pushes one-time codes', async () => {
    const u = await user({ push: ['ExpoTok[b]'] });
    await enqueueNotices(db, [
      {
        userId: u.id,
        templateKey: 'delivery.otp',
        payload: { shipmentId: randomUUID() },
        phone: '+919811111111',
      },
    ]);
    const r = await rows(u.id);
    expect(r.map((x) => [x.channel, x.toAddress])).toEqual([['sms', '+919811111111']]);
  });

  it('marketing needs consent and an active template', async () => {
    const yes = await user({ marketing: true });
    const no = await user({});
    await db.execute(
      sql`update notification_templates set active = true where key = 'promo.announcement' and channel = 'sms'`,
    );
    try {
      await enqueueNotices(db, [
        {
          userId: yes.id,
          templateKey: 'promo.announcement',
          payload: { message: 'Uniform week.' },
        },
        { userId: no.id, templateKey: 'promo.announcement', payload: { message: 'Uniform week.' } },
      ]);
    } finally {
      await db.execute(
        sql`update notification_templates set active = false where key = 'promo.announcement'`,
      );
    }
    expect((await rows(yes.id)).map((r) => r.channel)).toEqual(['sms']);
    expect(await rows(no.id)).toHaveLength(0);
  });
});

describe('outbox sender', () => {
  it('renders templates with send-time variables and marks rows sent', async () => {
    const u = await user({ email: 'asha@example.test' });
    await enqueueNotices(db, [
      {
        userId: u.id,
        templateKey: 'order.placed',
        payload: { orderNo: 'GK-T9', totalPaise: 123456 },
      },
    ]);
    const res = await send();
    expect(res.sent).toBeGreaterThanOrEqual(2);
    const sms = sent.find((m) => m.channel === 'sms' && m.to === u.phone)!;
    expect(sms.body).toBe(
      `Gurukulam Store: order GK-T9 is placed. Total Rs 1,234.56. Track it at ${APP_URL}/orders/GK-T9`,
    );
    expect(sms.templateId).toBe('DLT-order_placed');
    expect(sms.vars[0]).toEqual(['orderNo', 'GK-T9']);
    const email = sent.find((m) => m.channel === 'email' && m.to === 'asha@example.test')!;
    expect(email.subject).toBe('Order GK-T9 placed');
    expect(email.body).toContain('Hi Meera,');
    expect(email.html).toContain(`href="${APP_URL}/orders/GK-T9"`);
    const r = await rows(u.id);
    expect(r.every((x) => x.status === 'sent' && x.sentAt && !x.claimedAt)).toBe(true);
    // Nothing is due any more.
    sent.length = 0;
    expect((await send()).claimed).toBe(0);
  });

  it('retries transient failures with backoff, then gives up', async () => {
    const u = await user({});
    await enqueueNotices(db, [
      {
        userId: u.id,
        templateKey: 'order.placed',
        payload: { orderNo: 'GK-T10', totalPaise: 100 },
      },
    ]);
    next.sms = () => ({ ok: false, permanent: false, error: 'gateway 503' });
    await send();
    let [r] = await rows(u.id);
    expect(r!.status).toBe('queued');
    expect(r!.attempts).toBe(1);
    expect(r!.nextAttemptAt.getTime() - clock.getTime()).toBe(60_000);
    // Not due yet: a second run straight away sends nothing.
    expect((await send()).claimed).toBe(0);
    for (let i = 2; i <= MAX_ATTEMPTS; i++) {
      tick(400);
      await send();
    }
    [r] = await rows(u.id);
    expect(r!.status).toBe('failed');
    expect(r!.attempts).toBe(MAX_ATTEMPTS);
    expect(r!.error).toBe('gateway 503');
  });

  it('fails permanent errors at once and redacts the number', async () => {
    const u = await user({});
    await enqueueNotices(db, [
      {
        userId: u.id,
        templateKey: 'order.placed',
        payload: { orderNo: 'GK-T11', totalPaise: 100 },
      },
    ]);
    next.sms = (m) => ({ ok: false, permanent: true, error: `invalid number ${m.to}` });
    await send();
    const [r] = await rows(u.id);
    expect(r!.status).toBe('failed');
    expect(r!.error).not.toContain(u.phone);
  });

  it('skips rows whose channel is off or has no template', async () => {
    const u = await user({ whatsapp: true });
    await enqueueNotices(db, [
      {
        userId: u.id,
        templateKey: 'order.placed',
        payload: { orderNo: 'GK-T12', totalPaise: 100 },
      },
      { userId: u.id, templateKey: 'no.such.template', payload: {} },
    ]);
    offline.whatsapp = true;
    await send();
    const r = await rows(u.id);
    expect(r.find((x) => x.channel === 'whatsapp')!.status).toBe('skipped');
    expect(r.find((x) => x.templateKey === 'no.such.template')!).toMatchObject({
      status: 'skipped',
      error: 'no active template',
    });
  });

  it('decrypts a one-time code only into the outgoing message', async () => {
    const o = await placeOrder();
    await db.insert(schema.verificationCodes).values({
      shipmentId: o.shipmentId,
      kind: 'delivery_otp',
      codeHash: hashCode(PEPPER, 'delivery_otp', '482913'),
      hint: '13',
      codeCipher: encryptCode(PEPPER, '482913'),
      expiresAt: new Date(clock.getTime() + 3_600_000),
    });
    await enqueueNotices(db, [
      {
        userId: o.userId,
        templateKey: 'delivery.otp',
        payload: { orderNo: o.orderNo, shipmentId: o.shipmentId },
      },
    ]);
    next.sms = (m) => ({ ok: false, permanent: true, error: `rejected: ${m.body}` });
    await send();
    const msg = sent.find((m) => m.channel === 'sms' && m.body.includes('482913'));
    expect(msg?.body).toBe(
      `Gurukulam Store: share code 482913 with the delivery agent only when you receive order ${o.orderNo}.`,
    );
    const [r] = (await db.execute(sql`
      select payload::text as payload, error from notifications
       where template_key = 'delivery.otp' and payload->>'shipmentId' = ${o.shipmentId}`)) as unknown as {
      payload: string;
      error: string;
    }[];
    expect(r!.payload).not.toContain('482913');
    expect(r!.error).not.toContain('482913');
    expect(r!.error).toContain('******');

    // Once the code is used, a queued copy is skipped rather than sending a dead code.
    await db.execute(
      sql`update verification_codes set consumed_at = now() where shipment_id = ${o.shipmentId}`,
    );
    await enqueueNotices(db, [
      {
        userId: o.userId,
        templateKey: 'delivery.otp',
        payload: { orderNo: o.orderNo, shipmentId: o.shipmentId },
      },
    ]);
    sent.length = 0;
    await send();
    expect(sent.filter((m) => m.body.includes(o.orderNo))).toHaveLength(0);
  });

  it('sends push to every device and drops tokens the provider rejects', async () => {
    const u = await user({ push: ['ExpoTok[good]', 'ExpoTok[gone]'] });
    await enqueueNotices(db, [
      { userId: u.id, templateKey: 'shipment.delivered', payload: { orderNo: 'GK-T13' } },
    ]);
    next.push = () => ({ ok: true, providerMessageId: 'x', invalidTokens: ['ExpoTok[gone]'] });
    await send();
    const push = sent.find((m) => m.channel === 'push' && m.to === `user:${u.id}`)!;
    expect(push.pushTokens?.sort()).toEqual(['ExpoTok[gone]', 'ExpoTok[good]']);
    expect(push.data).toEqual({
      url: 'gurukulam://orders/GK-T13',
      link: `${APP_URL}/orders/GK-T13`,
    });
    const tokens = await db
      .select({ t: schema.pushTokens.token })
      .from(schema.pushTokens)
      .where(sql`${schema.pushTokens.userId} = ${u.id}`);
    expect(tokens.map((t) => t.t)).toEqual(['ExpoTok[good]']);
  });

  it('never sends a row twice when two senders run at once', async () => {
    const u = await user({});
    await enqueueNotices(db, [
      {
        userId: u.id,
        templateKey: 'order.placed',
        payload: { orderNo: 'GK-T14', totalPaise: 100 },
      },
    ]);
    await Promise.all([send(), send(), send()]);
    expect(sent.filter((m) => m.to === u.phone)).toHaveLength(1);
  });

  it('order placement queues order.placed through the outbox', async () => {
    const o = await placeOrder();
    const r = await rows(o.userId);
    expect(r.map((x) => [x.templateKey, x.channel])).toContainEqual(['order.placed', 'sms']);
  });
});

/** A Mumbai courier order, for a real shipment row. */
async function placeOrder() {
  const u = await user({});
  const [a] = await db
    .insert(schema.addresses)
    .values({
      userId: u.id,
      name: 'Meera Iyer',
      phone: u.phone,
      line1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
    })
    .returning();
  const owner = { userId: u.id };
  await addToCart(db, owner, { skuId: sku('crayons-24'), quantity: 1 });
  const view = await viewCart(db, owner, { pincode: '400001', now: WED_10AM });
  expect(view.ready).toBe(true);
  const s = await startCheckout(deps, {
    userId: u.id,
    addressId: a!.id,
    idempotencyKey: randomUUID(),
    now: WED_10AM,
  });
  const paymentId = `pay_${randomUUID().slice(0, 14)}`;
  const r = await verifyCheckoutCallback(deps, u.id, {
    sessionId: s.sessionId,
    providerOrderId: s.payment!.providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(PAY_SECRET, s.payment!.providerOrderId, paymentId),
  });
  expect(r.outcome).toBe('placed');
  const [ship] = await db
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.orderId} = ${r.orderId!}`);
  const [order] = await db
    .select({ orderNo: schema.orders.orderNo })
    .from(schema.orders)
    .where(sql`${schema.orders.id} = ${r.orderId!}`);
  return { userId: u.id, orderNo: order!.orderNo, shipmentId: ship!.id };
}
