import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature } from '@gk/payments';
import {
  cancelOrder,
  createPaymentLink,
  type FulfilmentActor,
  type FulfilmentDeps,
  openPaymentLink,
  paymentLinkView,
  startCheckout,
  startLinkPayment,
  verifyLinkCallback,
} from '../src';
import { handle, loc, setStock, sku, WED_10AM } from './helpers';
import { db } from './helpers';

const SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const NORTH = loc('store-blr-north');
const deps: FulfilmentDeps = {
  db,
  payments: createFakeProvider({ secret: SECRET }),
  pepper: PEPPER,
};
type UserActor = FulfilmentActor & { kind: 'user' };
const customer = (userId: string): UserActor => ({
  kind: 'user',
  user: { userId, roles: [{ role: 'customer', locationId: null }] },
});

async function payAtStoreOrder() {
  const userId = randomUUID();
  const phone = `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Link Parent' });
  const [cart] = await db
    .insert(schema.carts)
    .values({ userId, pincode: '560094' })
    .returning({ id: schema.carts.id });
  await db.insert(schema.cartItems).values({
    cartId: cart!.id,
    skuId: sku('tie'),
    quantity: 1,
    fulfilment: 'pickup',
    pickupLocationId: NORTH,
  });
  const s = await startCheckout(deps, {
    userId,
    paymentMode: 'pay_at_store',
    idempotencyKey: randomUUID(),
    now: WED_10AM,
  });
  const [ship] = await db
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.orderId} = ${s.orderId!}`);
  return { userId, orderNo: s.orderNo!, orderId: s.orderId!, shipment: ship! };
}

async function pay(token: string) {
  const start = await startLinkPayment(deps, token);
  const paymentId = `pay_${randomUUID().replace(/-/g, '').slice(0, 14)}`;
  return verifyLinkCallback(deps, {
    token,
    providerOrderId: start.providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(SECRET, start.providerOrderId, paymentId),
  });
}

beforeAll(async () => {
  await setStock('tie', { 'store-blr-north': 40 });
  await db.execute(sql`
    insert into settings (key, value) values ('pay_at_store_enabled', 'true'::jsonb)
    on conflict (key) do update set value = excluded.value`);
});
afterAll(async () => {
  await db.execute(
    sql`update settings set value = 'false'::jsonb where key = 'pay_at_store_enabled'`,
  );
  await handle.close();
});

describe('payment links (D-156)', () => {
  it('the customer pays a pay-at-store pickup online; the desk then collects nothing', async () => {
    const o = await payAtStoreOrder();
    await expect(
      createPaymentLink(deps, customer(randomUUID()), { shipmentId: o.shipment.id }),
    ).rejects.toThrow(/cannot make a payment link/);

    const link = await createPaymentLink(deps, customer(o.userId), {
      shipmentId: o.shipment.id,
      send: true,
    });
    expect(link.path).toBe(`/pay/${link.token}`);
    expect((await openPaymentLink(db, PEPPER, o.shipment.id))?.token).toBe(link.token);
    const view = await paymentLinkView(db, PEPPER, link.token);
    expect(view).toMatchObject({
      status: 'open',
      orderNo: o.orderNo,
      amountPaise: link.amountPaise,
    });
    expect(await paymentLinkView(db, PEPPER, 'x'.repeat(24))).toBeNull();

    // The notice carries the link id only, never the token.
    const [n] = (await db.execute(sql`
      select payload from notifications where user_id = ${o.userId} and template_key = 'payment.link'
      limit 1`)) as unknown as { payload: Record<string, unknown> }[];
    expect(n!.payload.paymentLinkId).toBe(link.id);
    expect(JSON.stringify(n!.payload)).not.toContain(link.token);

    expect((await pay(link.token)).outcome).toBe('paid');
    expect((await paymentLinkView(db, PEPPER, link.token))?.status).toBe('paid');
    await expect(startLinkPayment(deps, link.token)).rejects.toThrow(/no longer open/);
    await expect(
      createPaymentLink(deps, customer(o.userId), { shipmentId: o.shipment.id }),
    ).rejects.toThrow(/nothing is due/);

    // Cancelling now refunds the online payment through the provider.
    await cancelOrder(deps, customer(o.userId), { orderNo: o.orderNo, reason: 'changed mind' });
    const refunds = (await db.execute(sql`
      select method, amount_paise from refunds where order_id = ${o.orderId}`)) as unknown as {
      method: string;
      amount_paise: number;
    }[];
    expect(refunds).toEqual([{ method: 'provider', amount_paise: link.amountPaise }]);
  });

  it('a link replaced or closed before the money arrives refunds it', async () => {
    const o = await payAtStoreOrder();
    const first = await createPaymentLink(deps, customer(o.userId), { shipmentId: o.shipment.id });
    const start = await startLinkPayment(deps, first.token);
    await createPaymentLink(deps, customer(o.userId), { shipmentId: o.shipment.id });
    const paymentId = `pay_${randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const r = await verifyLinkCallback(deps, {
      token: first.token,
      providerOrderId: start.providerOrderId,
      providerPaymentId: paymentId,
      signature: fakeCheckoutSignature(SECRET, start.providerOrderId, paymentId),
    });
    expect(r.outcome).toBe('refunded');
    const [p] = (await db.execute(sql`
      select status from payments where provider_payment_id = ${paymentId}`)) as unknown as {
      status: string;
    }[];
    expect(p!.status).toBe('refunded');
    await expect(
      verifyLinkCallback(deps, {
        token: first.token,
        providerOrderId: start.providerOrderId,
        providerPaymentId: 'pay_forged',
        signature: 'bad',
      }),
    ).rejects.toThrow(/verify/);
    await cancelOrder(deps, customer(o.userId), { orderNo: o.orderNo, reason: 'test done' });
  });
});
