import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature, type PaymentProvider } from '@gk/payments';
import {
  addToCart,
  etaMinutes,
  liveTracking,
  reportPosition,
  adminDeliveryFallback,
  assertVerified,
  assignAgent,
  cancelOrder,
  codeQrPayload,
  codeQrToken,
  completeDelivery,
  confirmPickupHandover,
  decideReturn,
  decryptCode,
  dispatchDelivery,
  dispatchTransfer,
  expirePickups,
  failDelivery,
  type FulfilmentActor,
  type FulfilmentDeps,
  markPacked,
  markReturnPickedUp,
  reallocateShipment,
  receiveReturn,
  receiveTransfer,
  recordOpenBox,
  requestReturn,
  rescheduleDelivery,
  retryRefunds,
  setCartOptions,
  startCheckout,
  startPacking,
  storeQueue,
  verifyCheckoutCallback,
  verifyPickup,
  viewCart,
} from '../src';
import { actor, db, handle, loc, setStock, sku, WED_10AM } from './helpers';

const SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const NORTH = loc('store-blr-north');
const SOUTH = loc('store-blr-south');

let payments: PaymentProvider;
let deps: FulfilmentDeps;
let refundCalls = 0;
let refundsFail = false;

const key = () => randomUUID().replace(/-/g, '');
const later = (min: number) => new Date(WED_10AM.getTime() + min * 60_000);

type UserActor = FulfilmentActor & { kind: 'user' };
async function asUser(email: string): Promise<UserActor> {
  return { kind: 'user', user: (await actor(email)).actor };
}
/** A seeded user holding `role` at a location (emails are per store code). */
async function staffAt(locationId: string, role: string): Promise<UserActor> {
  const [r] = (await db.execute(sql`
    select p.email from user_roles ur join profiles p on p.id = ur.user_id
    where ur.role = ${role} and ur.location_id = ${locationId} limit 1`)) as unknown as {
    email: string;
  }[];
  return asUser(r!.email);
}
const customerActor = (userId: string): UserActor => ({
  kind: 'user',
  user: { userId, roles: [{ role: 'customer', locationId: null }] },
});

async function newCustomer() {
  const userId = randomUUID();
  const phone = `+9197${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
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

type Line = { skuKey: string; quantity: number; pickupAt?: string };

/** Cart → checkout → fake payment → order. Returns the order and its shipments. */
async function placeOrder(lines: Line[], opts: { shipTogether?: boolean } = {}) {
  const c = await newCustomer();
  const owner = { userId: c.userId };
  for (const l of lines)
    await addToCart(db, owner, {
      skuId: sku(l.skuKey),
      quantity: l.quantity,
      ...(l.pickupAt ? { fulfilment: 'pickup' as const, pickupLocationId: l.pickupAt } : {}),
    });
  if (opts.shipTogether) await setCartOptions(db, owner, { shipTogether: true });
  const view = await viewCart(db, owner, { pincode: '560094', now: WED_10AM });
  expect(view.ready).toBe(true);
  const s = await startCheckout(
    { db, payments, pepper: PEPPER },
    { userId: c.userId, addressId: c.addressId, idempotencyKey: key(), now: WED_10AM },
  );
  const paymentId = `pay_${key().slice(0, 14)}`;
  const r = await verifyCheckoutCallback({ db, payments, pepper: PEPPER }, c.userId, {
    sessionId: s.sessionId,
    providerOrderId: s.payment!.providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(SECRET, s.payment!.providerOrderId, paymentId),
  });
  expect(r.outcome).toBe('placed');
  const shipments = await db
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.orderId} = ${r.orderId!}`);
  return { ...c, orderId: r.orderId!, orderNo: r.orderNo!, shipments, total: s.totalPaise };
}

async function code(shipmentId: string, kind: 'pickup_code' | 'delivery_otp') {
  const [row] = await db
    .select()
    .from(schema.verificationCodes)
    .where(
      sql`${schema.verificationCodes.shipmentId} = ${shipmentId} and ${schema.verificationCodes.kind} = ${kind} and ${schema.verificationCodes.consumedAt} is null`,
    );
  return decryptCode(PEPPER, row!.codeCipher!)!;
}

async function shipment(id: string) {
  const [s] = await db
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.id} = ${id}`);
  return s!;
}
async function orderStatus(id: string) {
  const [o] = await db
    .select({ status: schema.orders.status })
    .from(schema.orders)
    .where(sql`${schema.orders.id} = ${id}`);
  return o!.status;
}
async function refundsOf(orderId: string) {
  return db
    .select()
    .from(schema.refunds)
    .where(sql`${schema.refunds.orderId} = ${orderId}`);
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
async function ledgerOk() {
  const [r] = (await db.execute(
    sql`select app.rebuild_inventory_levels(false) as n`,
  )) as unknown as { n: number }[];
  return r!.n;
}
async function itemsOf(shipmentId: string) {
  return db
    .select()
    .from(schema.shipmentItems)
    .where(sql`${schema.shipmentItems.shipmentId} = ${shipmentId}`);
}

async function openBox(shipmentId: string) {
  await db
    .update(schema.shipments)
    .set({ openBox: true })
    .where(sql`${schema.shipments.id} = ${shipmentId}`);
}

/** Assign the store's agent, pack and send out: returns the agent and the OTP. */
async function outForDelivery(shipmentId: string, at = later(30)) {
  const staff = await staffAt(NORTH, 'store_staff');
  const agent = await staffAt(NORTH, 'delivery_agent');
  await assignAgent(deps, staff, { shipmentId, agentId: agent.user.userId }, { now: at });
  await startPacking(deps, staff, { shipmentId }, { now: at });
  await dispatchDelivery(deps, staff, { shipmentId }, { now: at });
  return { agent, otp: await code(shipmentId, 'delivery_otp') };
}

beforeAll(() => {
  const real = createFakeProvider({ secret: SECRET });
  payments = {
    ...real,
    async refund(input) {
      refundCalls += 1;
      if (refundsFail) throw new Error('provider down');
      return real.refund(input);
    },
  };
  deps = { db, payments, pepper: PEPPER };
});
afterAll(() => handle.close());
// Stock is set once: resetting it under live orders would wipe their reservations.
beforeAll(async () => {
  await setStock('eraser', { 'store-blr-north': 200, 'store-blr-south': 200 });
  await setStock('pens-blue', { 'store-blr-north': 200 });
  await setStock('ruler-30', { 'store-blr-south': 50 });
});
beforeEach(() => {
  refundsFail = false;
});

describe('pickup', () => {
  it('pack → ready → verify (5 wrong tries lock) → handover commits stock', async () => {
    const o = await placeOrder([{ skuKey: 'pens-blue', quantity: 2, pickupAt: NORTH }]);
    const s = o.shipments[0]!;
    const staff = await staffAt(NORTH, 'store_staff');
    const otherStore = await staffAt(SOUTH, 'store_staff');

    await expect(startPacking(deps, otherStore, { shipmentId: s.id })).rejects.toThrow();
    await startPacking(deps, staff, { shipmentId: s.id }, { now: later(5) });
    // Not ready yet: handover is refused.
    await expect(
      confirmPickupHandover(deps, staff, {
        shipmentId: s.id,
        code: await code(s.id, 'pickup_code'),
      }),
    ).rejects.toThrow(/not ready/);
    const pickupNotices = () =>
      db.execute(sql`select count(*)::int as n from notifications n
        where n.template_key = 'pickup.code' and n.payload->>'shipmentId' = ${s.id}`) as unknown as Promise<
        [{ n: number }]
      >;
    // The code is shared only once the parcel is ready (D-183): nothing queued, nothing shown yet.
    expect((await pickupNotices())[0].n).toBe(0);
    expect(codeQrToken(PEPPER, s.id, 'pickup_code', later(60 * 24)).length).toBeGreaterThan(20);
    expect(
      await codeQrPayload(
        db,
        PEPPER,
        codeQrToken(PEPPER, s.id, 'pickup_code', later(60 * 24)),
        later(6),
      ),
    ).toBeNull();
    await markPacked(deps, staff, { shipmentId: s.id }, { now: later(10) });
    expect((await pickupNotices())[0].n).toBeGreaterThan(0);
    {
      const token = codeQrToken(PEPPER, s.id, 'pickup_code', later(60 * 24));
      expect(await codeQrPayload(db, PEPPER, token, later(20))).toBe(
        `GKPICKUP:${s.shipmentNo}:${await code(s.id, 'pickup_code')}`,
      );
      // Tampered, expired or for another kind: nothing.
      expect(await codeQrPayload(db, PEPPER, token.slice(0, -2) + 'xx', later(20))).toBeNull();
      expect(
        await codeQrPayload(db, 'another-pepper-0123456789abcdef', token, later(20)),
      ).toBeNull();
      expect(
        await codeQrPayload(
          db,
          PEPPER,
          codeQrToken(PEPPER, s.id, 'pickup_code', later(15)),
          later(20),
        ),
      ).toBeNull();
      expect(
        await codeQrPayload(
          db,
          PEPPER,
          codeQrToken(PEPPER, s.id, 'delivery_otp', later(60)),
          later(20),
        ),
      ).toBeNull();
    }
    // The default (open) queue lists it; regression for the status-array cast.
    const queue = await storeQueue(db, staff.user, NORTH);
    expect(queue.map((r) => r.id)).toContain(s.id);
    const ready = await shipment(s.id);
    expect(ready.status).toBe('ready_for_pickup');
    expect(ready.pickupWindow).toMatchObject({ readyDate: '2027-01-06', collectBy: '2027-01-13' });
    // A ready pickup counts as shipped for the order (D-069).
    expect(await orderStatus(o.orderId)).toBe('shipped');

    const plain = await code(s.id, 'pickup_code');
    const wrong = plain === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      const r = await verifyPickup(deps, staff, {
        locationId: NORTH,
        code: wrong,
        shipmentRef: s.shipmentNo,
      });
      expect(r.ok).toBe(false);
    }
    // Locked now, even with the right code.
    const locked = await verifyPickup(deps, staff, {
      locationId: NORTH,
      code: plain,
      shipmentRef: s.shipmentNo,
    });
    expect(locked).toMatchObject({ ok: false, attemptsLeft: 0 });
    expect(locked.ok || locked.lockedUntil).toBeTruthy();
    const [{ n }] = (await db.execute(sql`
      select count(*)::int as n from verification_attempts va
      join verification_codes vc on vc.id = va.verification_code_id where vc.shipment_id = ${s.id}`)) as unknown as [
      { n: number },
    ];
    expect(n).toBeGreaterThanOrEqual(5);

    // After the 15-minute lock the right code matches, by code alone too.
    const after = later(40);
    const m = await verifyPickup(deps, staff, { locationId: NORTH, code: plain }, { now: after });
    assertVerified(m, 'pickup code');
    expect(m).toMatchObject({ shipmentId: s.id, orderNo: o.orderNo });

    const before = await level('pens-blue', NORTH);
    const h = await confirmPickupHandover(
      deps,
      staff,
      { shipmentId: s.id, code: plain },
      { now: after },
    );
    expect(h).toMatchObject({ ok: true, orderNo: o.orderNo });
    const done = await shipment(s.id);
    expect(done).toMatchObject({ status: 'delivered', deliveredBy: staff.user.userId });
    expect(await level('pens-blue', NORTH)).toEqual({
      on_hand: before.on_hand - 2,
      reserved: before.reserved - 2,
    });
    expect(await orderStatus(o.orderId)).toBe('delivered');
    // The code is used up.
    await expect(
      confirmPickupHandover(deps, staff, { shipmentId: s.id, code: plain }, { now: after }),
    ).rejects.toThrow();
    expect(await ledgerOk()).toBe(0);
  });

  it('expires uncollected pickups: reminder first, then cancel + full refund', async () => {
    const o = await placeOrder([{ skuKey: 'pens-blue', quantity: 1, pickupAt: NORTH }]);
    const s = o.shipments[0]!;
    const staff = await staffAt(NORTH, 'store_staff');
    await startPacking(deps, staff, { shipmentId: s.id }, { now: later(5) });
    await markPacked(deps, staff, { shipmentId: s.id }, { now: later(10) });
    const { pickupExpiresAt } = await shipment(s.id);
    const reserved = (await level('pens-blue', NORTH)).reserved;

    const r1 = await expirePickups(deps, {
      now: new Date(pickupExpiresAt!.getTime() - 3 * 3_600_000),
    });
    expect(r1.reminded).toBeGreaterThanOrEqual(1);
    const r2 = await expirePickups(deps, {
      now: new Date(pickupExpiresAt!.getTime() - 2 * 3_600_000),
    });
    expect(r2.reminded).toBe(0);

    const r3 = await expirePickups(deps, { now: new Date(pickupExpiresAt!.getTime() + 60_000) });
    expect(r3.expired).toBeGreaterThanOrEqual(1);
    expect((await shipment(s.id)).status).toBe('expired');
    expect((await level('pens-blue', NORTH)).reserved).toBe(reserved - 1);
    const refunds = await refundsOf(o.orderId);
    expect(refunds.map((x) => [x.status, x.amountPaise])).toEqual([['processed', o.total]]);
    expect(await orderStatus(o.orderId)).toBe('cancelled');
    // Idempotent.
    expect(
      (await expirePickups(deps, { now: new Date(pickupExpiresAt!.getTime() + 120_000) })).expired,
    ).toBe(0);
    expect(await ledgerOk()).toBe(0);
  });
});

describe('own delivery', () => {
  it('OTP + open box with one item rejected: delivered, partial refund, goods come back', async () => {
    const o = await placeOrder([
      { skuKey: 'eraser', quantity: 2 },
      { skuKey: 'pens-blue', quantity: 1 },
    ]);
    const s = o.shipments[0]!;
    expect(s.mode).toBe('own_delivery');
    await openBox(s.id);
    const { agent, otp } = await outForDelivery(s.id);
    expect((await shipment(s.id)).status).toBe('out_for_delivery');
    const items = await itemsOf(s.id);
    const [pensLine] = await db
      .select()
      .from(schema.orderItems)
      .where(
        sql`${schema.orderItems.orderId} = ${o.orderId} and ${schema.orderItems.skuId} = ${sku('pens-blue')}`,
      );
    const pens = items.find((i) => i.orderItemId === pensLine!.id)!;

    // Rejecting without a photo is refused.
    await expect(
      recordOpenBox(deps, agent, {
        shipmentId: s.id,
        results: items.map((i) =>
          i.id === pens.id
            ? { shipmentItemId: i.id, ok: false, reason: 'torn' }
            : { shipmentItemId: i.id, ok: true },
        ),
      }),
    ).rejects.toThrow(/photo/);
    await recordOpenBox(deps, agent, {
      shipmentId: s.id,
      results: items.map((i) =>
        i.id === pens.id
          ? { shipmentItemId: i.id, ok: false, reason: 'torn pack', photoKey: 'pod/x.jpg' }
          : { shipmentItemId: i.id, ok: true },
      ),
    });
    const wrong = await completeDelivery(deps, agent, {
      shipmentId: s.id,
      otp: otp === '000000' ? '111111' : '000000',
    });
    expect(wrong.ok).toBe(false);
    const done = await completeDelivery(
      deps,
      agent,
      { shipmentId: s.id, otp, lat: 12.97, lng: 77.59, photoKeys: ['pod/door.jpg'] },
      { now: later(90) },
    );
    expect(done).toMatchObject({ ok: true, status: 'delivered' });
    if (!done.ok) throw new Error('unreachable');
    expect(done.refundPaise).toBe(pensLine!.lineTotalPaise);
    const refunds = await refundsOf(o.orderId);
    expect(refunds.map((x) => [x.status, x.amountPaise])).toEqual([
      ['processed', pensLine!.lineTotalPaise],
    ]);
    const [ret] = await db
      .select()
      .from(schema.returns)
      .where(sql`${schema.returns.orderId} = ${o.orderId}`);
    expect(ret).toMatchObject({ source: 'open_box' });
    const [proof] = await db
      .select()
      .from(schema.deliveryProofs)
      .where(sql`${schema.deliveryProofs.shipmentId} = ${s.id}`);
    expect(proof).toBeTruthy();

    // Back at the store, staff book the rejected pens in.
    const staff = await staffAt(NORTH, 'store_staff');
    const onHand = (await level('pens-blue', NORTH)).on_hand;
    const retItems = await db
      .select()
      .from(schema.returnItems)
      .where(sql`${schema.returnItems.returnId} = ${ret!.id}`);
    await receiveReturn(deps, staff, {
      returnId: ret!.id,
      items: retItems.map((i) => ({ returnItemId: i.id, condition: 'resellable' as const })),
    });
    expect((await level('pens-blue', NORTH)).on_hand).toBe(onHand + 1);
    // No second refund at receipt.
    expect(await refundsOf(o.orderId)).toHaveLength(1);
    expect(await orderStatus(o.orderId)).toMatch(/delivered|partially_returned/);
    expect(await ledgerOk()).toBe(0);
  });

  it('everything rejected at the door: full refund including delivery', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 1 }]);
    const s = o.shipments[0]!;
    await openBox(s.id);
    const { agent, otp } = await outForDelivery(s.id);
    const items = await itemsOf(s.id);
    await recordOpenBox(deps, agent, {
      shipmentId: s.id,
      results: items.map((i) => ({
        shipmentItemId: i.id,
        ok: false,
        reason: 'wrong colour',
        photoKey: 'pod/y.jpg',
      })),
    });
    const r = await completeDelivery(deps, agent, { shipmentId: s.id, otp }, { now: later(60) });
    expect(r).toMatchObject({ ok: true, status: 'rejected_at_door', refundPaise: o.total });
    expect((await shipment(s.id)).status).toBe('rejected_at_door');
    expect((await refundsOf(o.orderId)).map((x) => x.amountPaise)).toEqual([o.total]);
    expect(await ledgerOk()).toBe(0);
  });

  it('failed → rescheduled → out again; stock is committed once', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 3 }]);
    const s = o.shipments[0]!;
    const start = await level('eraser', NORTH);
    const { agent } = await outForDelivery(s.id);
    expect(await level('eraser', NORTH)).toEqual({
      on_hand: start.on_hand - 3,
      reserved: start.reserved - 3,
    });
    await expect(failDelivery(deps, agent, { shipmentId: s.id, reason: ' ' })).rejects.toThrow();
    await failDelivery(
      deps,
      agent,
      { shipmentId: s.id, reason: 'customer away' },
      { now: later(60) },
    );
    const failed = await shipment(s.id);
    expect(failed).toMatchObject({ status: 'delivery_failed', deliveryAttempts: 1 });
    await expect(
      rescheduleDelivery(deps, agent, { shipmentId: s.id, date: '2027-01-07' }, { now: later(70) }),
    ).rejects.toThrow();
    const staff = await staffAt(NORTH, 'store_staff');
    await rescheduleDelivery(
      deps,
      staff,
      { shipmentId: s.id, date: '2027-01-07' },
      { now: later(70) },
    );
    expect((await shipment(s.id)).status).toBe('rescheduled');
    await dispatchDelivery(deps, staff, { shipmentId: s.id }, { now: later(60 * 24) });
    const otp = await code(s.id, 'delivery_otp');
    const r = await completeDelivery(
      deps,
      agent,
      { shipmentId: s.id, otp },
      { now: later(60 * 25) },
    );
    expect(r).toMatchObject({ ok: true, status: 'delivered', refundPaise: 0 });
    expect(await level('eraser', NORTH)).toEqual({
      on_hand: start.on_hand - 3,
      reserved: start.reserved - 3,
    });
    expect(await ledgerOk()).toBe(0);
  });

  it('admin fallback needs a reason and photo; agents of other orders are refused', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 1 }]);
    const s = o.shipments[0]!;
    const { otp } = await outForDelivery(s.id);
    const southAgent = await staffAt(SOUTH, 'delivery_agent');
    await expect(completeDelivery(deps, southAgent, { shipmentId: s.id, otp })).rejects.toThrow();
    const admin = await asUser('admin@penpencil.test');
    await expect(
      adminDeliveryFallback(deps, admin, { shipmentId: s.id, reason: 'phone lost', photoKeys: [] }),
    ).rejects.toThrow(/photo/);
    await adminDeliveryFallback(
      deps,
      admin,
      { shipmentId: s.id, reason: 'customer phone lost', photoKeys: ['pod/z.jpg'] },
      { now: later(80) },
    );
    expect((await shipment(s.id)).status).toBe('delivered');
    const [{ n }] = (await db.execute(sql`
      select count(*)::int as n from audit_logs
      where action = 'delivery.fallback' and entity_id = ${s.id}`)) as unknown as [{ n: number }];
    expect(n).toBe(1);
  });
});

describe('cancellations, returns and refunds', () => {
  it('customer cancels before packing: stock released, full refund', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 2 }]);
    const before = await level('eraser', NORTH);
    const stranger = customerActor(randomUUID());
    await expect(
      cancelOrder(deps, stranger, { orderNo: o.orderNo, reason: 'changed mind' }),
    ).rejects.toThrow();
    await cancelOrder(deps, customerActor(o.userId), {
      orderNo: o.orderNo,
      reason: 'changed mind',
    });
    expect(await level('eraser', NORTH)).toEqual({
      on_hand: before.on_hand,
      reserved: before.reserved - 2,
    });
    expect(await orderStatus(o.orderId)).toBe('cancelled');
    expect((await refundsOf(o.orderId)).map((r) => [r.status, r.amountPaise])).toEqual([
      ['processed', o.total],
    ]);
    // Twice is refused, not double-refunded.
    await expect(
      cancelOrder(deps, customerActor(o.userId), { orderNo: o.orderNo, reason: 'again' }),
    ).rejects.toThrow();
    expect(await refundsOf(o.orderId)).toHaveLength(1);
    expect(await ledgerOk()).toBe(0);
  });

  it('cannot cancel once packing has started', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 1 }]);
    const staff = await staffAt(NORTH, 'store_staff');
    await startPacking(deps, staff, { shipmentId: o.shipments[0]!.id });
    await expect(
      cancelOrder(deps, customerActor(o.userId), { orderNo: o.orderNo, reason: 'late' }),
    ).rejects.toThrow();
  });

  it('refunds survive a provider outage and are retried with backoff', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 1 }]);
    refundsFail = true;
    const calls = refundCalls;
    await cancelOrder(
      deps,
      customerActor(o.userId),
      { orderNo: o.orderNo, reason: 'changed mind' },
      { now: later(5) },
    );
    expect(refundCalls).toBe(calls + 1);
    let [r] = await refundsOf(o.orderId);
    expect(r).toMatchObject({ status: 'failed', attempts: 1, lastError: 'provider down' });
    expect(r!.nextAttemptAt!.getTime()).toBeGreaterThan(later(5).getTime());
    // Not due yet.
    expect((await retryRefunds(deps, { now: later(6) })).tried).toBe(0);
    refundsFail = false;
    const res = await retryRefunds(deps, { now: later(60) });
    expect(res.processed).toBeGreaterThanOrEqual(1);
    [r] = await refundsOf(o.orderId);
    expect(r).toMatchObject({ status: 'processed' });
    const [pay] = await db
      .select({ status: schema.payments.status })
      .from(schema.payments)
      .where(sql`${schema.payments.orderId} = ${o.orderId}`);
    expect(pay!.status).toBe('refunded');
  });

  it('return request → approve → pick up → receive → refund', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 2 }]);
    const s = o.shipments[0]!;
    const { agent, otp } = await outForDelivery(s.id);
    await completeDelivery(deps, agent, { shipmentId: s.id, otp }, { now: later(60) });
    const [item] = await db
      .select()
      .from(schema.orderItems)
      .where(sql`${schema.orderItems.orderId} = ${o.orderId}`);
    const me = customerActor(o.userId);

    await expect(
      requestReturn(
        deps,
        me,
        { orderNo: o.orderNo, lines: [{ orderItemId: item!.id, quantity: 3, reason: 'damaged' }] },
        { now: later(120) },
      ),
    ).rejects.toThrow();
    // Out of the return window.
    await expect(
      requestReturn(
        deps,
        me,
        { orderNo: o.orderNo, lines: [{ orderItemId: item!.id, quantity: 1, reason: 'damaged' }] },
        { now: later(60 * 24 * 30) },
      ),
    ).rejects.toThrow();
    const { returnIds } = await requestReturn(
      deps,
      me,
      {
        orderNo: o.orderNo,
        lines: [{ orderItemId: item!.id, quantity: 1, reason: 'damaged' }],
        note: 'cracked',
      },
      { now: later(120) },
    );
    expect(returnIds).toHaveLength(1);
    const id = returnIds[0]!;
    const staff = await staffAt(NORTH, 'store_staff');
    const manager = await staffAt(NORTH, 'store_manager');
    await expect(decideReturn(deps, staff, { returnId: id, approve: true })).rejects.toThrow();
    await decideReturn(deps, manager, { returnId: id, approve: true }, { now: later(130) });
    await markReturnPickedUp(deps, agent, id, { now: later(140) });
    const items = await db
      .select()
      .from(schema.returnItems)
      .where(sql`${schema.returnItems.returnId} = ${id}`);
    const before = await level('eraser', NORTH);
    await receiveReturn(
      deps,
      staff,
      { returnId: id, items: items.map((i) => ({ returnItemId: i.id, condition: 'damaged' })) },
      { now: later(150) },
    );
    // Booked in and written off: on hand unchanged, both moves in the ledger.
    expect((await level('eraser', NORTH)).on_hand).toBe(before.on_hand);
    const refunds = await refundsOf(o.orderId);
    expect(refunds.map((r) => [r.status, r.amountPaise])).toEqual([
      ['processed', Math.floor(item!.lineTotalPaise / 2)],
    ]);
    const [ret] = await db
      .select()
      .from(schema.returns)
      .where(sql`${schema.returns.id} = ${id}`);
    expect(ret!.status).toBe('refunded');
    expect(await ledgerOk()).toBe(0);
  });
});

describe('allocation', () => {
  it('admin moves a confirmed delivery to another store; invoice reissued', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 2 }]);
    const s = o.shipments[0]!;
    expect(s.locationId).toBe(NORTH);
    const staff = await staffAt(NORTH, 'store_staff');
    await expect(
      reallocateShipment(deps, staff, { shipmentId: s.id, locationId: SOUTH, reason: 'busy' }),
    ).rejects.toThrow();
    const admin = await asUser('admin@penpencil.test');
    const nBefore = await level('eraser', NORTH);
    const sBefore = await level('eraser', SOUTH);
    await reallocateShipment(
      deps,
      admin,
      { shipmentId: s.id, locationId: SOUTH, reason: 'north store closed today' },
      { now: later(10) },
    );
    expect((await shipment(s.id)).locationId).toBe(SOUTH);
    expect((await level('eraser', NORTH)).reserved).toBe(nBefore.reserved - 2);
    expect((await level('eraser', SOUTH)).reserved).toBe(sBefore.reserved + 2);
    const invoices = await db
      .select()
      .from(schema.invoices)
      .where(sql`${schema.invoices.shipmentId} = ${s.id}`);
    expect(invoices).toHaveLength(2);
    expect(invoices.filter((i) => i.voidedAt == null)).toHaveLength(1);
    expect(await ledgerOk()).toBe(0);
  });

  it('a consolidation transfer arriving at the hub confirms the shipment', async () => {
    await setStock('sharpener', { 'store-blr-north': 3 });
    const o = await placeOrder(
      [
        { skuKey: 'sharpener', quantity: 2 },
        { skuKey: 'ruler-30', quantity: 1 },
      ],
      { shipTogether: true },
    );
    const s = o.shipments[0]!;
    expect(s.status).toBe('awaiting_transfer');
    const [t] = await db
      .select()
      .from(schema.stockTransfers)
      .where(sql`${schema.stockTransfers.id} = ${s.consolidationTransferId!}`);
    const lines = await db
      .select()
      .from(schema.stockTransferItems)
      .where(sql`${schema.stockTransferItems.transferId} = ${t!.id}`);
    const fromMgr = await actor(
      (
        (await db.execute(sql`
          select p.email from user_roles ur join profiles p on p.id = ur.user_id
          where ur.role = 'store_manager' and ur.location_id = ${t!.fromLocationId} limit 1`)) as unknown as {
          email: string;
        }[]
      )[0]!.email,
    );
    const toMgr = await actor(
      (
        (await db.execute(sql`
          select p.email from user_roles ur join profiles p on p.id = ur.user_id
          where ur.role = 'store_manager' and ur.location_id = ${t!.toLocationId} limit 1`)) as unknown as {
          email: string;
        }[]
      )[0]!.email,
    );
    await dispatchTransfer(fromMgr, {
      transferId: t!.id,
      lines: lines.map((l) => ({ itemId: l.id, quantity: l.qtyRequested })),
    });
    await receiveTransfer(toMgr, {
      transferId: t!.id,
      lines: lines.map((l) => ({ itemId: l.id, quantity: l.qtyRequested })),
    });
    const after = await shipment(s.id);
    expect(after.status).toBe('confirmed');
    const items = await itemsOf(s.id);
    expect(items.every((i) => i.heldQty === i.quantity)).toBe(true);
    expect(await ledgerOk()).toBe(0);
  });
});

describe('live tracking (D-205)', () => {
  it('only the assigned agent shares, only the customer sees it, and it ends with the drop', async () => {
    const o = await placeOrder([{ skuKey: 'eraser', quantity: 1 }]);
    const s = o.shipments[0]!;
    await db.execute(sql`update orders
      set address_snapshot = address_snapshot || '{"lat": 13.04, "lng": 77.59}'::jsonb
      where id = ${o.orderId}`);
    // Not out yet: nothing to share, nothing to see.
    const other = await staffAt(NORTH, 'store_staff');
    expect((await liveTracking(db, o.userId, s.id)).active).toBe(false);
    const { agent, otp } = await outForDelivery(s.id);
    const me = agent.user.userId;
    await expect(
      reportPosition(db, other.user.userId, s.id, { lat: 13, lng: 77.6 }),
    ).rejects.toMatchObject({ code: 'not_tracking' });
    await expect(reportPosition(db, me, s.id, { lat: 200, lng: 0 })).rejects.toMatchObject({
      code: 'invalid',
    });

    const t0 = new Date();
    expect(
      await reportPosition(db, me, s.id, { lat: 13.0, lng: 77.59, accuracyM: 12.4 }, t0),
    ).toEqual({ saved: true });
    // A second report within a few seconds is ignored.
    const soon = new Date(t0.getTime() + 2_000);
    expect(await reportPosition(db, me, s.id, { lat: 13.01, lng: 77.59 }, soon)).toEqual({
      saved: false,
    });
    const live = await liveTracking(db, o.userId, s.id, soon);
    expect(live).toMatchObject({
      active: true,
      position: { lat: 13.0, lng: 77.59, accuracyM: 12 },
      destination: { lat: 13.04, lng: 77.59 },
    });
    expect(live.distanceKm).toBeCloseTo(4.4, 1);
    expect(live.etaMinutes).toBe(etaMinutes(live.distanceKm!));
    // Someone else's order is not found; a stale point is hidden.
    await expect(liveTracking(db, other.user.userId, s.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    const late = new Date(t0.getTime() + 11 * 60_000);
    expect((await liveTracking(db, o.userId, s.id, late)).position).toBeNull();

    await completeDelivery(deps, agent, { shipmentId: s.id, otp }, { now: later(60) });
    const [left] = (await db.execute(
      sql`select count(*)::int as n from delivery_positions where shipment_id = ${s.id}`,
    )) as unknown as { n: number }[];
    expect(left!.n).toBe(0);
    expect((await liveTracking(db, o.userId, s.id)).active).toBe(false);
    await expect(reportPosition(db, me, s.id, { lat: 13, lng: 77.6 })).rejects.toMatchObject({
      code: 'not_tracking',
    });
  });

  it('estimates minutes from distance', () => {
    expect(etaMinutes(0)).toBe(1);
    expect(etaMinutes(4)).toBe(18);
  });
});
