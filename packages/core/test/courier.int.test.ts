import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature } from '@gk/payments';
import {
  createFakeShippingProvider,
  createManualProvider,
  fakeScanBody,
  fakeShippingToken,
  type Shipping,
  type ShippingProvider,
  type TrackingEvent,
} from '@gk/shipping';
import {
  addToCart,
  bookCourier,
  cancelShipment,
  courierLabel,
  courierOptions,
  decideNdr,
  type FulfilmentActor,
  type FulfilmentDeps,
  handleShippingWebhook,
  markHandedToCourier,
  markPacked,
  pollCourierTracking,
  setCourierStatus,
  startCheckout,
  startPacking,
  verifyCheckoutCallback,
  viewCart,
} from '../src';
import { actor, db, handle, loc, setStock, sku, WED_10AM } from './helpers';

const PAY_SECRET = 'test-fake-payments-secret';
const SHIP_SECRET = 'test-session-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const CWH = loc('cwh-blr');
const TOKEN = fakeShippingToken(SHIP_SECRET);

let deps: FulfilmentDeps;
const calls = { cancel: 0, pickup: 0 };
let cancelFails = false;
let tracked: TrackingEvent[] = [];
let trackedAwb = '';

const key = () => randomUUID().replace(/-/g, '');
const at = (min: number) => new Date(WED_10AM.getTime() + min * 60_000);

type UserActor = FulfilmentActor & { kind: 'user' };
const asUser = async (email: string): Promise<UserActor> => ({
  kind: 'user',
  user: (await actor(email)).actor,
});
async function staffAt(locationId: string, role: string): Promise<UserActor> {
  const [r] = (await db.execute(sql`
    select p.email from user_roles ur join profiles p on p.id = ur.user_id
    where ur.role = ${role} and ur.location_id = ${locationId} limit 1`)) as unknown as {
    email: string;
  }[];
  return asUser(r!.email);
}

/** A Mumbai order: only the central warehouse serves it, by courier. */
async function courierOrder(lines: { skuKey: string; quantity: number }[]) {
  const userId = randomUUID();
  const phone = `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Test Parent' });
  const [a] = await db
    .insert(schema.addresses)
    .values({
      userId,
      name: 'Test Parent',
      phone,
      line1: '1 Marine Drive',
      city: 'Mumbai',
      state: 'Maharashtra',
      pincode: '400001',
    })
    .returning();
  const owner = { userId };
  for (const l of lines) await addToCart(db, owner, { skuId: sku(l.skuKey), quantity: l.quantity });
  const view = await viewCart(db, owner, { pincode: '400001', now: WED_10AM });
  expect(view.ready).toBe(true);
  const s = await startCheckout(deps, {
    userId,
    addressId: a!.id,
    idempotencyKey: key(),
    now: WED_10AM,
  });
  const paymentId = `pay_${key().slice(0, 14)}`;
  const r = await verifyCheckoutCallback(deps, userId, {
    sessionId: s.sessionId,
    providerOrderId: s.payment!.providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(PAY_SECRET, s.payment!.providerOrderId, paymentId),
  });
  expect(r.outcome).toBe('placed');
  const ships = await db
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.orderId} = ${r.orderId!}`);
  expect(ships).toHaveLength(1);
  expect(ships[0]!.mode).toBe('courier');
  expect(ships[0]!.locationId).toBe(CWH);
  return { userId, orderId: r.orderId!, shipment: ships[0]! };
}

async function shipment(id: string) {
  const [s] = await db
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.id} = ${id}`);
  return s!;
}
async function level(skuKey: string) {
  const [r] = (await db.execute(sql`
    select on_hand::int, reserved::int from inventory_levels
    where sku_id = ${sku(skuKey)} and location_id = ${CWH}`)) as unknown as {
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

/** Packed and ready_to_ship at the warehouse. */
async function readyToShip(shipmentId: string) {
  const staff = await staffAt(CWH, 'store_staff');
  await startPacking(deps, staff, { shipmentId }, { now: at(10) });
  await markPacked(deps, staff, { shipmentId }, { now: at(20) });
  return staff;
}

function scan(awb: string, label: string, min: number) {
  return handleShippingWebhook(
    deps,
    {
      provider: 'fake',
      headers: new Headers({ 'x-api-key': TOKEN }),
      rawBody: fakeScanBody(awb, label, at(min)),
    },
    { now: at(min) },
  );
}

beforeAll(async () => {
  const fake = createFakeShippingProvider({ secret: SHIP_SECRET });
  const spied: ShippingProvider = {
    ...fake,
    async cancel(b) {
      calls.cancel += 1;
      if (cancelFails) throw new Error('courier API down');
      return fake.cancel(b);
    },
    async schedulePickup(b, o) {
      calls.pickup += 1;
      return fake.schedulePickup(b, o);
    },
    async track(b) {
      return b.awb === trackedAwb ? tracked : [];
    },
  };
  const list = [spied, createManualProvider()];
  const shipping: Shipping = {
    list,
    get: (n) => list.find((p) => p.name === n),
    default: spied,
  };
  deps = { db, payments: createFakeProvider({ secret: PAY_SECRET }), pepper: PEPPER, shipping };
  await setStock('crayons-24', { 'cwh-blr': 100 });
  await setStock('watercolours', { 'cwh-blr': 100 });
});
afterAll(() => handle.close());
beforeEach(() => {
  cancelFails = false;
  tracked = [];
  trackedAwb = '';
});

describe('courier booking', () => {
  it('books with the provider, prints a label, and tracks to delivery from webhooks', async () => {
    const o = await courierOrder([{ skuKey: 'crayons-24', quantity: 2 }]);
    const staff = await readyToShip(o.shipment.id);

    const opts = await courierOptions(deps, staff, { shipmentId: o.shipment.id });
    expect(opts.providers.map((p) => p.name)).toEqual(['fake', 'manual']);
    expect(opts.rates.length).toBeGreaterThan(0);
    expect(opts.weightG).toBe(360);

    const before = calls.pickup;
    const r = await bookCourier(
      deps,
      staff,
      { shipmentId: o.shipment.id, provider: 'fake', courierId: 'fake-surface' },
      { now: at(30) },
    );
    expect(r.awb).toMatch(/^FK/);
    expect(r.pickupScheduledFor).toBe('2027-01-06');
    expect(calls.pickup).toBe(before + 1);
    let s = await shipment(o.shipment.id);
    expect(s.status).toBe('awb_assigned');
    expect(s.provider).toBe('fake');
    expect(s.courierName).toBe('Test Surface');
    expect(s.courierBookingAt).toBeNull();

    // A second booking is refused.
    await expect(
      bookCourier(deps, staff, { shipmentId: o.shipment.id, provider: 'fake' }, { now: at(31) }),
    ).rejects.toMatchObject({ code: 'not_bookable' });

    const label = await courierLabel(deps, staff, { shipmentId: o.shipment.id });
    expect(Buffer.from(label.pdf).subarray(0, 5).toString()).toBe('%PDF-');

    // Customers cannot fetch the label.
    const customer: UserActor = {
      kind: 'user',
      user: { userId: o.userId, roles: [{ role: 'customer', locationId: null }] },
    };
    await expect(courierLabel(deps, customer, { shipmentId: o.shipment.id })).rejects.toMatchObject(
      { code: 'not_found' },
    );

    const held = await level('crayons-24');
    await markHandedToCourier(deps, staff, { shipmentId: o.shipment.id }, { now: at(60) });
    const after = await level('crayons-24');
    expect(after.on_hand).toBe(held.on_hand - 2);
    expect(after.reserved).toBe(held.reserved - 2);

    expect((await scan(r.awb, 'IN TRANSIT', 120)).status).toBe('processed');
    expect((await scan(r.awb, 'IN TRANSIT', 120)).status).toBe('duplicate');
    expect((await shipment(o.shipment.id)).status).toBe('in_transit');

    const bad = await handleShippingWebhook(deps, {
      provider: 'fake',
      headers: new Headers({ 'x-api-key': 'nope' }),
      rawBody: fakeScanBody(r.awb, 'DELIVERED', at(130)),
    });
    expect(bad.status).toBe('invalid_signature');

    await scan(r.awb, 'OUT FOR DELIVERY', 200);
    await scan(r.awb, 'DELIVERED', 300);
    s = await shipment(o.shipment.id);
    expect(s.status).toBe('delivered');
    expect(s.deliveredAt).not.toBeNull();
    const [order] = await db
      .select({ status: schema.orders.status })
      .from(schema.orders)
      .where(sql`${schema.orders.id} = ${o.orderId}`);
    expect(order!.status).toBe('delivered');

    // A late, older-looking scan is stored but does not move a delivered shipment.
    await scan(r.awb, 'IN TRANSIT', 310);
    expect((await shipment(o.shipment.id)).status).toBe('delivered');
    const events = await db
      .select()
      .from(schema.shipmentTrackingEvents)
      .where(sql`${schema.shipmentTrackingEvents.shipmentId} = ${o.shipment.id}`);
    expect(events.length).toBeGreaterThanOrEqual(4);
    const notices = await db
      .select({ key: schema.notifications.templateKey })
      .from(schema.notifications)
      .where(sql`${schema.notifications.payload}->>'shipmentId' = ${o.shipment.id}`);
    expect(notices.map((n) => n.key)).toContain('shipment.picked_up_by_courier');
    expect(await ledgerOk()).toBe(0);
  });

  it('a later scan implies the steps it skipped (and commits stock)', async () => {
    const o = await courierOrder([{ skuKey: 'watercolours', quantity: 1 }]);
    const staff = await readyToShip(o.shipment.id);
    const r = await bookCourier(
      deps,
      staff,
      { shipmentId: o.shipment.id, provider: 'fake' },
      { now: at(30) },
    );
    const held = await level('watercolours');
    await scan(r.awb, 'OUT FOR DELIVERY', 400);
    expect((await shipment(o.shipment.id)).status).toBe('out_for_delivery');
    expect((await level('watercolours')).on_hand).toBe(held.on_hand - 1);
    const evs = await db
      .select({ to: schema.shipmentEvents.toStatus, actor: schema.shipmentEvents.actorType })
      .from(schema.shipmentEvents)
      .where(sql`${schema.shipmentEvents.shipmentId} = ${o.shipment.id}`)
      .orderBy(schema.shipmentEvents.createdAt);
    expect(evs.slice(-3).map((e) => e.to)).toEqual([
      'picked_up_by_courier',
      'in_transit',
      'out_for_delivery',
    ]);
    expect(evs.at(-1)!.actor).toBe('provider_webhook');
    // D-194: the customer gets a delivery code for the courier, and a message with it.
    const codes = await db
      .select()
      .from(schema.verificationCodes)
      .where(
        sql`${schema.verificationCodes.shipmentId} = ${o.shipment.id} and ${schema.verificationCodes.kind} = 'delivery_otp' and ${schema.verificationCodes.consumedAt} is null`,
      );
    expect(codes).toHaveLength(1);
    expect(codes[0]!.codeCipher).toBeTruthy();
    const notes = await db
      .select({ key: schema.notifications.templateKey })
      .from(schema.notifications)
      .where(
        sql`${schema.notifications.templateKey} = 'delivery.otp' and ${schema.notifications.payload}->>'shipmentId' = ${o.shipment.id}`,
      );
    expect(notes.length).toBeGreaterThan(0);
  });

  it('NDR → admin decides → return to origin restocks and refunds the goods only', async () => {
    const o = await courierOrder([{ skuKey: 'crayons-24', quantity: 3 }]);
    const staff = await readyToShip(o.shipment.id);
    const admin = await asUser('admin@gurukulam.test');
    const r = await bookCourier(
      deps,
      staff,
      { shipmentId: o.shipment.id, provider: 'fake' },
      { now: at(30) },
    );
    await markHandedToCourier(deps, staff, { shipmentId: o.shipment.id }, { now: at(60) });
    const shipped = await level('crayons-24');
    await scan(r.awb, 'OUT FOR DELIVERY', 100);
    await scan(r.awb, 'UNDELIVERED', 200);
    let s = await shipment(o.shipment.id);
    expect(s.status).toBe('ndr');
    expect(s.deliveryAttempts).toBe(1);
    expect(s.ndrReason).toBeTruthy();

    await expect(
      decideNdr(deps, staff, {
        shipmentId: o.shipment.id,
        action: 'reattempt',
        note: 'call first',
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      decideNdr(deps, admin, { shipmentId: o.shipment.id, action: 'reattempt', note: '' }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await decideNdr(
      deps,
      admin,
      { shipmentId: o.shipment.id, action: 'reattempt', note: 'call before coming' },
      { now: at(210) },
    );
    s = await shipment(o.shipment.id);
    expect(s.status).toBe('ndr');
    expect(s.ndrAction).toBe('reattempt');

    await scan(r.awb, 'OUT FOR DELIVERY', 300);
    await scan(r.awb, 'UNDELIVERED', 400);
    await decideNdr(
      deps,
      admin,
      { shipmentId: o.shipment.id, action: 'rto', note: 'customer unreachable' },
      { now: at(410) },
    );
    expect((await shipment(o.shipment.id)).status).toBe('rto_initiated');

    await scan(r.awb, 'RTO DELIVERED', 900);
    s = await shipment(o.shipment.id);
    expect(s.status).toBe('rto_delivered');
    expect((await level('crayons-24')).on_hand).toBe(shipped.on_hand + 3);

    const [ret] = await db
      .select()
      .from(schema.returns)
      .where(sql`${schema.returns.shipmentId} = ${o.shipment.id}`);
    expect(ret!.source).toBe('rto');
    const [line] = await db
      .select()
      .from(schema.orderItems)
      .where(sql`${schema.orderItems.orderId} = ${o.orderId}`);
    expect(line!.shippingAllocPaise).toBeGreaterThan(0);
    expect(ret!.refundPaise).toBe(line!.lineTotalPaise);
    const refunds = await db
      .select()
      .from(schema.refunds)
      .where(sql`${schema.refunds.orderId} = ${o.orderId}`);
    expect(refunds.map((x) => x.amountPaise)).toEqual([line!.lineTotalPaise]);
    const [order] = await db
      .select({ status: schema.orders.status })
      .from(schema.orders)
      .where(sql`${schema.orders.id} = ${o.orderId}`);
    // Nothing reached the customer: the order ends cancelled (PLAN §D.4).
    expect(order!.status).toBe('cancelled');
    expect(await ledgerOk()).toBe(0);
  });
});

describe('manual AWB and admin moves', () => {
  it('staff type the AWB; admins move it by hand; staff confirm the return', async () => {
    const o = await courierOrder([{ skuKey: 'watercolours', quantity: 2 }]);
    const staff = await readyToShip(o.shipment.id);
    const admin = await asUser('admin@gurukulam.test');
    await expect(
      bookCourier(deps, staff, { shipmentId: o.shipment.id, provider: 'manual' }),
    ).rejects.toMatchObject({ code: 'invalid' });
    const r = await bookCourier(
      deps,
      staff,
      {
        shipmentId: o.shipment.id,
        provider: 'manual',
        manual: { awb: 'DTDC12345678', courierName: 'DTDC' },
      },
      { now: at(30) },
    );
    expect(r.pickupScheduledFor).toBeNull();
    let s = await shipment(o.shipment.id);
    expect(s.status).toBe('awb_assigned');
    expect(s.provider).toBe('manual');
    await expect(courierLabel(deps, staff, { shipmentId: o.shipment.id })).rejects.toMatchObject({
      code: 'no_label',
    });

    await markHandedToCourier(deps, staff, { shipmentId: o.shipment.id }, { now: at(40) });
    await expect(
      setCourierStatus(deps, staff, { shipmentId: o.shipment.id, to: 'in_transit', reason: 'x' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await setCourierStatus(
      deps,
      admin,
      { shipmentId: o.shipment.id, to: 'rto_initiated', reason: 'courier says address wrong' },
      { now: at(50) },
    );
    const before = await level('watercolours');
    await setCourierStatus(
      deps,
      staff,
      { shipmentId: o.shipment.id, to: 'rto_delivered', reason: 'parcel back at the warehouse' },
      { now: at(60) },
    );
    s = await shipment(o.shipment.id);
    expect(s.status).toBe('rto_delivered');
    expect((await level('watercolours')).on_hand).toBe(before.on_hand + 2);
    expect(await ledgerOk()).toBe(0);
  });
});

describe('cancellation and polling', () => {
  it('cancelling a booked shipment cancels at the provider first, and refuses if that fails', async () => {
    const o = await courierOrder([{ skuKey: 'crayons-24', quantity: 1 }]);
    const staff = await readyToShip(o.shipment.id);
    const admin = await asUser('admin@gurukulam.test');
    await bookCourier(
      deps,
      staff,
      { shipmentId: o.shipment.id, provider: 'fake' },
      { now: at(30) },
    );

    cancelFails = true;
    const n = calls.cancel;
    await expect(
      cancelShipment(deps, admin, { shipmentId: o.shipment.id, reason: 'wrong address' }),
    ).rejects.toMatchObject({ code: 'courier_error' });
    expect(calls.cancel).toBe(n + 1);
    expect((await shipment(o.shipment.id)).status).toBe('awb_assigned');

    // Staff cannot cancel at all (the provider is not called).
    await expect(
      cancelShipment(deps, staff, { shipmentId: o.shipment.id, reason: 'x' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(calls.cancel).toBe(n + 1);

    cancelFails = false;
    const held = await level('crayons-24');
    await cancelShipment(deps, admin, { shipmentId: o.shipment.id, reason: 'wrong address' });
    expect(calls.cancel).toBe(n + 2);
    expect((await shipment(o.shipment.id)).status).toBe('cancelled');
    expect((await level('crayons-24')).reserved).toBe(held.reserved - 1);
  });

  it('the polling job applies provider tracking to stale shipments', async () => {
    const o = await courierOrder([{ skuKey: 'watercolours', quantity: 1 }]);
    const staff = await readyToShip(o.shipment.id);
    const r = await bookCourier(
      deps,
      staff,
      { shipmentId: o.shipment.id, provider: 'fake' },
      { now: at(30) },
    );
    await markHandedToCourier(deps, staff, { shipmentId: o.shipment.id }, { now: at(40) });
    trackedAwb = r.awb;
    tracked = [
      {
        providerStatus: 'In Transit',
        mapped: 'in_transit',
        at: at(100),
        location: 'Pune hub',
        note: null,
        dedupeKey: `fake:${r.awb}:poll:1`,
      },
    ];
    const res = await pollCourierTracking(deps, { now: at(200) });
    expect(res.checked).toBeGreaterThanOrEqual(1);
    expect(res.failed).toBe(0);
    let s = await shipment(o.shipment.id);
    expect(s.status).toBe('in_transit');
    expect(s.lastTrackingSyncAt).not.toBeNull();

    // Synced recently: not polled again.
    tracked = [
      {
        providerStatus: 'Out for delivery',
        mapped: 'out_for_delivery',
        at: at(210),
        location: null,
        note: null,
        dedupeKey: `fake:${r.awb}:poll:2`,
      },
    ];
    await pollCourierTracking(deps, { now: at(260) });
    expect((await shipment(o.shipment.id)).status).toBe('in_transit');
    await pollCourierTracking(deps, { now: at(400) });
    s = await shipment(o.shipment.id);
    expect(s.status).toBe('out_for_delivery');
  });
});
