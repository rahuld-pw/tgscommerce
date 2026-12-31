import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  createFakeProvider,
  fakeCheckoutSignature,
  fakeSign,
  type PaymentProvider,
} from '@gk/payments';
import {
  addToCart,
  cancelCheckout,
  type CheckoutDeps,
  codeMatches,
  completePayment,
  decryptCode,
  expireReservations,
  handlePaymentWebhook,
  mergeGuestCart,
  removeCartItem,
  setCartOptions,
  startCheckout,
  updateCartItem,
  verifyCheckoutCallback,
  viewCart,
} from '../src';
import { db, handle, loc, setStock, sku, WED_10AM } from './helpers';

const SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
let payments: PaymentProvider;
let deps: CheckoutDeps;

const NORTH = loc('store-blr-north');
const SOUTH = loc('store-blr-south');

async function newCustomer(): Promise<{ userId: string; addressId: string }> {
  const userId = randomUUID();
  const phone = `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Test Parent' });
  const [a] = await db
    .insert(schema.addresses)
    .values({
      userId,
      name: 'Test Parent',
      phone,
      line1: '1 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560094',
    })
    .returning();
  return { userId, addressId: a!.id };
}

const key = () => randomUUID().replace(/-/g, '');

async function ledgerOk() {
  const [r] = (await db.execute(
    sql`select app.rebuild_inventory_levels(false) as n`,
  )) as unknown as { n: number }[];
  return r!.n;
}

async function level(skuKey: string, locationId: string) {
  const [r] = (await db.execute(sql`
    select on_hand::int, reserved::int from inventory_levels
    where sku_id = ${sku(skuKey)} and location_id = ${locationId}`)) as unknown as {
    on_hand: number;
    reserved: number;
  }[];
  return r ?? { on_hand: 0, reserved: 0 };
}

/** Pay a session the way the browser would after the provider's checkout. */
async function pay(userId: string, sessionId: string, providerOrderId: string) {
  const paymentId = `pay_${key().slice(0, 14)}`;
  return verifyCheckoutCallback(deps, userId, {
    sessionId,
    providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(SECRET, providerOrderId, paymentId),
  });
}

beforeAll(() => {
  payments = createFakeProvider({ secret: SECRET });
  deps = { db, payments, pepper: PEPPER };
});
afterAll(() => handle.close());

describe('cart', () => {
  beforeEach(async () => {
    await setStock('eraser', { 'store-blr-north': 20, 'cwh-blr': 50 });
    await setStock('ruler-30', { 'store-blr-north': 20, 'cwh-blr': 50 });
  });

  it('adds up identical lines, caps at 99, switches fulfilment by merging', async () => {
    // Enough stock for 99: the cart is also held to the stock (D-207).
    await setStock('eraser', { 'store-blr-north': 20, 'cwh-blr': 120 });
    const { userId } = await newCustomer();
    const owner = { userId };
    await addToCart(db, owner, { skuId: sku('eraser'), quantity: 2 });
    await addToCart(db, owner, { skuId: sku('eraser'), quantity: 3 });
    const p = await addToCart(db, owner, {
      skuId: sku('eraser'),
      quantity: 1,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    let view = await viewCart(db, owner, { pincode: '560094', now: WED_10AM });
    expect(view.lines.map((l) => [l.fulfilment, l.quantity])).toEqual([
      ['delivery', 5],
      ['pickup', 1],
    ]);
    // Moving the pickup line to delivery merges it into the delivery line.
    await updateCartItem(db, owner, p.itemId, { fulfilment: 'delivery' });
    view = await viewCart(db, owner, { now: WED_10AM });
    expect(view.lines.map((l) => [l.fulfilment, l.quantity])).toEqual([['delivery', 6]]);
    await updateCartItem(db, owner, view.lines[0]!.id, { quantity: 99 });
    await addToCart(db, owner, { skuId: sku('eraser'), quantity: 5 });
    view = await viewCart(db, owner, { now: WED_10AM });
    expect(view.lines[0]!.quantity).toBe(99);
    await expect(updateCartItem(db, owner, view.lines[0]!.id, { quantity: 0 })).rejects.toThrow(
      /quantity/,
    );
    await removeCartItem(db, owner, view.lines[0]!.id);
    expect((await viewCart(db, owner)).lines).toEqual([]);
  });

  it('never lets one owner touch another owner’s lines', async () => {
    const a = await newCustomer();
    const b = await newCustomer();
    const { itemId } = await addToCart(
      db,
      { userId: a.userId },
      { skuId: sku('eraser'), quantity: 1 },
    );
    await expect(removeCartItem(db, { userId: b.userId }, itemId)).rejects.toThrow(/not found/);
    await expect(removeCartItem(db, { guestToken: 'someone-else' }, itemId)).rejects.toThrow(
      /not found/,
    );
  });

  it('merges a guest cart into the user cart at sign-in', async () => {
    const { userId } = await newCustomer();
    const guestToken = `g_${key()}`;
    await addToCart(db, { guestToken }, { skuId: sku('eraser'), quantity: 2 });
    await addToCart(db, { guestToken }, { skuId: sku('ruler-30'), quantity: 1 });
    await setCartOptions(db, { guestToken }, { couponCode: 'freeship' });
    await addToCart(db, { userId }, { skuId: sku('eraser'), quantity: 1 });
    expect(await mergeGuestCart(db, guestToken, userId)).toEqual({ merged: 2 });
    const view = await viewCart(db, { userId }, { pincode: '560094', now: WED_10AM });
    expect(view.couponCode).toBe('FREESHIP');
    expect(view.lines.map((l) => [l.skuCode, l.quantity])).toEqual([
      ['ERASER', 3],
      ['RULER-30', 1],
    ]);
    // Idempotent: the guest cart is gone.
    expect(await mergeGuestCart(db, guestToken, userId)).toEqual({ merged: 0 });
    expect((await viewCart(db, { guestToken })).lines).toEqual([]);
  });

  it('flags lines that cannot be fulfilled at the new pincode, and price changes', async () => {
    const { userId } = await newCustomer();
    const owner = { userId };
    const { itemId } = await addToCart(db, owner, {
      skuId: sku('eraser'),
      quantity: 2,
      seenPricePaise: 1,
    });
    let view = await viewCart(db, owner, { pincode: '560094', now: WED_10AM });
    expect(view.lines[0]!.priceChange).toEqual({
      fromPaise: 1,
      toPaise: view.lines[0]!.unitPricePaise,
    });
    expect(view.ready).toBe(true);
    expect(view.quote!.totals.totalPaise).toBeGreaterThan(0);
    // Seen now: the next view has no notice.
    view = await viewCart(db, owner, { now: WED_10AM });
    expect(view.lines[0]!.priceChange).toBeNull();

    await setStock('eraser', { 'store-blr-north': 1 });
    view = await viewCart(db, owner, { now: WED_10AM });
    expect(view.lines[0]).toMatchObject({ problem: 'out_of_stock', maxQuantity: 1 });
    expect(view.ready).toBe(false);
    const [row] = await db
      .select({ u: schema.cartItems.unserviceable })
      .from(schema.cartItems)
      .where(sql`${schema.cartItems.id} = ${itemId}`);
    expect(row!.u).toBe(true);

    view = await viewCart(db, owner, { pincode: '110001', now: WED_10AM });
    expect(view.lines[0]!.problem).toMatch(/not_deliverable|out_of_stock|unknown_pincode/);
  });
});

describe('checkout → payment → order', () => {
  beforeEach(async () => {
    await setStock('eraser', { 'store-blr-north': 10, 'cwh-blr': 10 });
    await setStock('ruler-30', { 'store-blr-south': 5 });
    await setStock('pens-blue', { 'store-blr-north': 5 });
  });

  it('places an order with delivery + pickup shipments exactly once', async () => {
    const c = await newCustomer();
    const owner = { userId: c.userId };
    await addToCart(db, owner, { skuId: sku('eraser'), quantity: 2 });
    await addToCart(db, owner, {
      skuId: sku('pens-blue'),
      quantity: 1,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    const view = await viewCart(db, owner, { pincode: '560094', now: WED_10AM });
    expect(view.ready).toBe(true);

    const idem = key();
    const s = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: idem,
      expectedTotalPaise: view.quote!.totals.totalPaise,
      now: WED_10AM,
    });
    expect(s).toMatchObject({
      status: 'payment_pending',
      totalPaise: view.quote!.totals.totalPaise,
    });
    expect(s.payment!.providerOrderId).toMatch(/^fake_order_/);
    // Retrying with the same key returns the same session.
    expect(
      (
        await startCheckout(deps, {
          userId: c.userId,
          addressId: c.addressId,
          idempotencyKey: idem,
        })
      ).sessionId,
    ).toBe(s.sessionId);
    expect((await level('eraser', NORTH)).reserved).toBe(2);
    expect((await level('pens-blue', NORTH)).reserved).toBe(1);

    // A forged signature is refused.
    await expect(
      verifyCheckoutCallback(deps, c.userId, {
        sessionId: s.sessionId,
        providerOrderId: s.payment!.providerOrderId,
        providerPaymentId: 'pay_forged',
        signature: '00'.repeat(32),
      }),
    ).rejects.toThrow(/verify/);

    const r = await pay(c.userId, s.sessionId, s.payment!.providerOrderId);
    expect(r.outcome).toBe('placed');
    expect(r.orderNo).toMatch(/^GK-\d{6}-\d{5}$/);

    const [order] = await db
      .select()
      .from(schema.orders)
      .where(sql`${schema.orders.id} = ${r.orderId}`);
    expect(order!.totalPaise).toBe(s.totalPaise);
    const shipments = await db
      .select()
      .from(schema.shipments)
      .where(sql`${schema.shipments.orderId} = ${r.orderId}`)
      .orderBy(schema.shipments.shipmentNo);
    expect(shipments.map((x) => [x.mode, x.locationId, x.status]).sort()).toEqual(
      [
        ['own_delivery', NORTH, 'confirmed'],
        ['pickup', NORTH, 'confirmed'],
      ].sort(),
    );
    const pickup = shipments.find((x) => x.mode === 'pickup')!;
    expect(pickup.pickupWindow).toMatchObject({ readyDate: '2027-01-06', collectBy: '2027-01-13' });
    const [code] = await db
      .select()
      .from(schema.verificationCodes)
      .where(sql`${schema.verificationCodes.shipmentId} = ${pickup.id}`);
    const plain = decryptCode(PEPPER, code!.codeCipher!)!;
    expect(plain).toMatch(/^\d{6}$/);
    expect(code!.hint).toBe(plain.slice(-2));
    expect(codeMatches(PEPPER, 'pickup_code', plain, code!.codeHash)).toBe(true);
    expect(decryptCode('another-pepper-0123456789abcdef', code!.codeCipher!)).toBeNull();

    const invoices = await db
      .select()
      .from(schema.invoices)
      .where(
        sql`${schema.invoices.shipmentId} = any(${'{' + shipments.map((x) => x.id).join(',') + '}'}::uuid[])`,
      );
    expect(invoices).toHaveLength(2);
    for (const inv of invoices) expect(inv.invoiceNo).toMatch(/^BLRN\/26-27\/\d{5}$/);
    const events = await db
      .select()
      .from(schema.shipmentEvents)
      .where(sql`${schema.shipmentEvents.shipmentId} = ${pickup.id}`);
    expect(events).toHaveLength(1);

    // Order lines sum to the order; shipping spread over lines.
    const items = await db
      .select()
      .from(schema.orderItems)
      .where(sql`${schema.orderItems.orderId} = ${r.orderId}`);
    const goods = items.reduce((a, i) => a + i.lineTotalPaise, 0);
    const ship = items.reduce((a, i) => a + i.shippingAllocPaise, 0);
    expect(goods + ship).toBe(order!.totalPaise);
    expect(ship).toBe(order!.shippingPaise);

    // Stock stays reserved (committed) until it leaves the store; the cart is emptied.
    expect((await level('eraser', NORTH)).reserved).toBe(2);
    const res = await db
      .select({ status: schema.stockReservations.status })
      .from(schema.stockReservations)
      .where(sql`${schema.stockReservations.checkoutSessionId} = ${s.sessionId}`);
    expect(res.every((x) => x.status === 'committed')).toBe(true);
    expect((await viewCart(db, owner)).lines).toEqual([]);

    // Duplicate callback / webhook: no second order.
    const again = await completePayment(deps, {
      providerOrderId: s.payment!.providerOrderId,
      providerPaymentId: 'pay_other',
      actor: { actorType: 'provider_webhook' },
    });
    expect(again).toMatchObject({ outcome: 'already_paid', orderId: r.orderId });
    const [{ n }] = (await db.execute(
      sql`select count(*)::int as n from orders where checkout_session_id = ${s.sessionId}`,
    )) as unknown as [{ n: number }];
    expect(n).toBe(1);
    expect(await ledgerOk()).toBe(0);
  });

  it('webhooks are verified and deduplicated', async () => {
    const c = await newCustomer();
    await addToCart(db, { userId: c.userId }, { skuId: sku('eraser'), quantity: 1 });
    await setCartOptions(db, { userId: c.userId }, { pincode: '560094' });
    const s = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    const body = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_1',
            order_id: s.payment!.providerOrderId,
            amount: s.totalPaise,
            method: 'upi',
          },
        },
      },
    });
    const eventId = `evt_${key()}`;
    expect(
      (
        await handlePaymentWebhook(deps, {
          rawBody: body,
          signature: 'bad',
          eventIdHeader: eventId,
        })
      ).status,
    ).toBe('invalid_signature');
    const sig = fakeSign(SECRET, body);
    expect(
      (await handlePaymentWebhook(deps, { rawBody: body, signature: sig, eventIdHeader: eventId }))
        .status,
    ).toBe('processed');
    expect(
      (await handlePaymentWebhook(deps, { rawBody: body, signature: sig, eventIdHeader: eventId }))
        .status,
    ).toBe('duplicate');
    const [p] = await db
      .select()
      .from(schema.payments)
      .where(sql`${schema.payments.providerPaymentId} = 'pay_wh_1'`);
    expect(p).toMatchObject({ status: 'captured', method: 'upi' });
    expect(p!.orderId).not.toBeNull();
  });

  it('refunds a payment for the wrong amount and creates no order', async () => {
    const c = await newCustomer();
    await addToCart(db, { userId: c.userId }, { skuId: sku('eraser'), quantity: 1 });
    const s = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    const r = await completePayment(deps, {
      providerOrderId: s.payment!.providerOrderId,
      providerPaymentId: 'pay_short_1',
      amountPaise: s.totalPaise - 100,
      actor: { actorType: 'provider_webhook' },
    });
    expect(r).toMatchObject({ outcome: 'refunded', orderId: null });
    expect((await level('eraser', NORTH)).reserved).toBe(0);
    const [p] = await db
      .select()
      .from(schema.payments)
      .where(sql`${schema.payments.providerPaymentId} = 'pay_short_1'`);
    expect(p!.status).toBe('refunded');
  });

  it('a late payment re-reserves, or is refunded when the stock is gone', async () => {
    const a = await newCustomer();
    await addToCart(db, { userId: a.userId }, { skuId: sku('pens-blue'), quantity: 5 });
    const s = await startCheckout(deps, {
      userId: a.userId,
      addressId: a.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    // The hold lapses…
    expect(
      (await expireReservations(db, { now: new Date(WED_10AM.getTime() + 3600_000) })).expired,
    ).toBeGreaterThan(0);
    expect((await level('pens-blue', NORTH)).reserved).toBe(0);
    // …and someone else buys the stock.
    const b = await newCustomer();
    await addToCart(db, { userId: b.userId }, { skuId: sku('pens-blue'), quantity: 5 });
    const sb = await startCheckout(deps, {
      userId: b.userId,
      addressId: b.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    expect((await pay(b.userId, sb.sessionId, sb.payment!.providerOrderId)).outcome).toBe('placed');
    // A's money arrives: refunded, no order.
    expect((await pay(a.userId, s.sessionId, s.payment!.providerOrderId)).outcome).toBe('refunded');

    // With stock available again, a late payment simply goes through.
    await setStock('pens-blue', { 'store-blr-north': 5 });
    const c = await newCustomer();
    await addToCart(db, { userId: c.userId }, { skuId: sku('pens-blue'), quantity: 2 });
    const sc = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    await expireReservations(db, { now: new Date(WED_10AM.getTime() + 3600_000) });
    expect((await pay(c.userId, sc.sessionId, sc.payment!.providerOrderId)).outcome).toBe('placed');
    expect((await level('pens-blue', NORTH)).reserved).toBe(2);
    expect(await ledgerOk()).toBe(0);
  });

  it('ship together consolidates through a transfer; separate ships split', async () => {
    const c = await newCustomer();
    const owner = { userId: c.userId };
    await setStock('eraser', { 'store-blr-north': 3 });
    await addToCart(db, owner, { skuId: sku('eraser'), quantity: 2 });
    await addToCart(db, owner, { skuId: sku('ruler-30'), quantity: 1 });
    let view = await viewCart(db, owner, { pincode: '560094', now: WED_10AM });
    expect(view.shipments.map((x) => x.locationId).sort()).toEqual([NORTH, SOUTH].sort());

    await setCartOptions(db, owner, { shipTogether: true });
    view = await viewCart(db, owner, { now: WED_10AM });
    expect(view.shipments).toHaveLength(1);
    expect(view.shipments[0]).toMatchObject({ awaitingTransfer: true });
    const hub = view.shipments[0]!.locationId;

    const s = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    const r = await pay(c.userId, s.sessionId, s.payment!.providerOrderId);
    const [ship] = await db
      .select()
      .from(schema.shipments)
      .where(sql`${schema.shipments.orderId} = ${r.orderId}`);
    expect(ship).toMatchObject({ status: 'awaiting_transfer', locationId: hub });
    const transfers = await db
      .select()
      .from(schema.stockTransfers)
      .where(sql`${schema.stockTransfers.orderId} = ${r.orderId}`);
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({
      reason: 'consolidation',
      status: 'approved',
      toLocationId: hub,
    });
    expect(ship!.consolidationTransferId).toBe(transfers[0]!.id);
    // Source stock stays held, now by the transfer.
    const from = transfers[0]!.fromLocationId;
    const moved = from === SOUTH ? 'ruler-30' : 'eraser';
    expect((await level(moved, from)).reserved).toBe(from === SOUTH ? 1 : 2);
    expect(await ledgerOk()).toBe(0);
  });

  it('exactly the available stock sells under concurrent checkouts', async () => {
    await setStock('pens-blue', { 'store-blr-north': 2 });
    const buyers = await Promise.all(Array.from({ length: 5 }, () => newCustomer()));
    for (const b of buyers)
      await addToCart(db, { userId: b.userId }, { skuId: sku('pens-blue'), quantity: 1 });
    const results = await Promise.allSettled(
      buyers.map((b) =>
        startCheckout(deps, {
          userId: b.userId,
          addressId: b.addressId,
          idempotencyKey: key(),
          now: WED_10AM,
        }),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    expect(ok).toHaveLength(2);
    for (const r of results)
      if (r.status === 'rejected')
        expect((r.reason as { code?: string }).code).toBe('cart_changed');
    expect((await level('pens-blue', NORTH)).reserved).toBe(2);
    expect(await ledgerOk()).toBe(0);
  });

  it('refuses COD while disabled and stale totals; cancelling releases the hold', async () => {
    const c = await newCustomer();
    await addToCart(db, { userId: c.userId }, { skuId: sku('eraser'), quantity: 1 });
    await expect(
      startCheckout(deps, {
        userId: c.userId,
        addressId: c.addressId,
        idempotencyKey: key(),
        paymentMode: 'cod',
        now: WED_10AM,
      }),
    ).rejects.toMatchObject({ code: 'cod_unavailable' });
    await expect(
      startCheckout(deps, {
        userId: c.userId,
        addressId: c.addressId,
        idempotencyKey: key(),
        expectedTotalPaise: 1,
        now: WED_10AM,
      }),
    ).rejects.toMatchObject({ code: 'price_changed' });
    await expect(
      startCheckout(deps, { userId: c.userId, idempotencyKey: key(), now: WED_10AM }),
    ).rejects.toMatchObject({
      code: 'address_required',
    });
    const s = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    expect((await level('eraser', NORTH)).reserved).toBe(1);
    await cancelCheckout(deps, c.userId, s.sessionId);
    expect((await level('eraser', NORTH)).reserved).toBe(0);
    await expect(cancelCheckout(deps, randomUUID(), s.sessionId)).rejects.toThrow(/not found/);
  });

  it('COD places the order immediately when enabled', async () => {
    await db.execute(sql`update settings set value = 'true'::jsonb where key = 'cod_enabled'`);
    try {
      const c = await newCustomer();
      await addToCart(db, { userId: c.userId }, { skuId: sku('eraser'), quantity: 1 });
      const s = await startCheckout(deps, {
        userId: c.userId,
        addressId: c.addressId,
        idempotencyKey: key(),
        paymentMode: 'cod',
        now: WED_10AM,
      });
      expect(s).toMatchObject({ status: 'paid', paymentMode: 'cod', payment: null });
      expect(s.orderNo).toMatch(/^GK-/);

      // Pickup-only orders cannot be COD: there is no delivery partner to collect.
      const p = await newCustomer();
      await setCartOptions(db, { userId: p.userId }, { pincode: '560094' });
      await addToCart(
        db,
        { userId: p.userId },
        { skuId: sku('eraser'), quantity: 1, fulfilment: 'pickup', pickupLocationId: NORTH },
      );
      await expect(
        startCheckout(deps, {
          userId: p.userId,
          idempotencyKey: key(),
          paymentMode: 'cod',
          now: WED_10AM,
        }),
      ).rejects.toMatchObject({ code: 'cod_unavailable' });
    } finally {
      await db.execute(sql`update settings set value = 'false'::jsonb where key = 'cod_enabled'`);
    }
  });

  it('coupon: reserved at checkout, confirmed with the order', async () => {
    const c = await newCustomer();
    const owner = { userId: c.userId };
    await setStock('eraser', { 'store-blr-north': 50 });
    await addToCart(db, owner, { skuId: sku('eraser'), quantity: 40 });
    await setCartOptions(db, owner, { couponCode: 'FREESHIP' });
    const view = await viewCart(db, owner, { pincode: '560094', userId: c.userId, now: WED_10AM });
    expect(view.quote!.couponProblem).toBeNull();
    const s = await startCheckout(deps, {
      userId: c.userId,
      addressId: c.addressId,
      idempotencyKey: key(),
      now: WED_10AM,
    });
    const [red] = await db
      .select()
      .from(schema.couponRedemptions)
      .where(sql`${schema.couponRedemptions.checkoutSessionId} = ${s.sessionId}`);
    expect(red!.status).toBe('reserved');
    const r = await pay(c.userId, s.sessionId, s.payment!.providerOrderId);
    const [after] = await db
      .select()
      .from(schema.couponRedemptions)
      .where(sql`${schema.couponRedemptions.checkoutSessionId} = ${s.sessionId}`);
    expect(after).toMatchObject({ status: 'confirmed', orderId: r.orderId });
    const [o] = await db
      .select()
      .from(schema.orders)
      .where(sql`${schema.orders.id} = ${r.orderId}`);
    expect(o!.shippingPaise).toBe(0);
    expect(o!.couponId).not.toBeNull();
  });
});

describe('customer orders and documents', () => {
  it('lists own orders, reveals the pickup code to the owner once ready, builds documents', async () => {
    const { actor, getMyOrder, invoiceDocument, listMyOrders, packingSlipDocument } =
      await import('../src').then(async (m) => ({
        ...m,
        actor: (await import('./helpers')).actor,
      }));
    const { renderInvoicePdf, renderPackingSlipPdf } = await import('@gk/documents');
    await setStock('pens-blue', { 'store-blr-north': 5 });
    const c = await newCustomer();
    await addToCart(
      db,
      { userId: c.userId },
      {
        skuId: sku('pens-blue'),
        quantity: 2,
        fulfilment: 'pickup',
        pickupLocationId: NORTH,
      },
    );
    await setCartOptions(db, { userId: c.userId }, { pincode: '560094' });
    const s = await startCheckout(deps, { userId: c.userId, idempotencyKey: key(), now: WED_10AM });
    const r = await pay(c.userId, s.sessionId, s.payment!.providerOrderId);

    const list = await listMyOrders(db, c.userId);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      orderNo: r.orderNo,
      itemCount: 2,
      shipments: [{ mode: 'pickup', status: 'confirmed' }],
    });

    // Not shown while the order is only confirmed (D-183) …
    const early = await getMyOrder(db, c.userId, r.orderNo!, PEPPER);
    expect(early.shipmentDetails[0]!.pickupCode).toBeNull();
    // … but once the parcel is ready at the store.
    await db.execute(
      sql`update shipments set status = 'ready_for_pickup' where id = ${early.shipmentDetails[0]!.id}`,
    );
    const detail = await getMyOrder(db, c.userId, r.orderNo!, PEPPER);
    const ship = detail.shipmentDetails[0]!;
    expect(ship.pickupCode).toMatch(/^\d{6}$/);
    expect(ship.pickupHint).toBe(ship.pickupCode!.slice(-2));
    expect(ship.items).toEqual([{ orderItemId: detail.items[0]!.id, quantity: 2 }]);
    expect(detail.address).toBeNull();

    const other = await newCustomer();
    await expect(getMyOrder(db, other.userId, r.orderNo!, PEPPER)).rejects.toThrow(/not found/);
    await expect(invoiceDocument(db, other.userId, ship.id)).rejects.toThrow(/not found/);

    const inv = await invoiceDocument(db, c.userId, ship.id);
    expect(inv.invoiceNo).toBe(ship.invoiceNo);
    expect(inv.lines.reduce((a, l) => a + l.totalPaise, 0)).toBe(inv.totals.totalPaise);
    expect((await renderInvoicePdf(inv)).length).toBeGreaterThan(1000);

    await expect(
      packingSlipDocument(
        db,
        { userId: c.userId, roles: [{ role: 'customer', locationId: null }] },
        ship.id,
      ),
    ).rejects.toThrow();
    const manager = await actor('manager.gk-blr-n@penpencil.test');
    const slip = await packingSlipDocument(db, manager.actor, ship.id);
    expect(slip.items).toEqual([expect.objectContaining({ code: 'PENS-BLUE', quantity: 2 })]);
    expect((await renderPackingSlipPdf(slip)).length).toBeGreaterThan(500);
    const southMgr = await actor('manager.gk-blr-s@penpencil.test');
    await expect(packingSlipDocument(db, southMgr.actor, ship.id)).rejects.toThrow();
  });
});
