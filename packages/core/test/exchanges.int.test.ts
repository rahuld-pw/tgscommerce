import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  cancelMyExchange,
  completeExchange,
  deskExchange,
  deskExchangeOptions,
  exchangeOptions,
  expireExchanges,
  gstReturn,
  returnableItems,
  requestExchange,
  storeExchanges,
  tillExpected,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { PEPPER, placePaidOrder } from './order-helper';

const NORTH = loc('store-blr-north');
const SOUTH = loc('store-blr-south');

const level = async (key: string, at = NORTH) => {
  const [r] = (await db.execute(sql`
    select on_hand::int as on_hand, reserved::int as reserved from inventory_levels
     where sku_id = ${sku(key)} and location_id = ${at}`)) as unknown as {
    on_hand: number;
    reserved: number;
  }[];
  return { onHand: Number(r?.on_hand ?? 0), reserved: Number(r?.reserved ?? 0) };
};

/** A delivered order of `quantity` × shirt size 24 from BLR North (the test skips delivery). */
async function deliveredShirt(quantity = 1) {
  const o = await placePaidOrder('Karnataka', '560094', {
    skuId: sku('shirt-24'),
    quantity,
    fulfilment: 'pickup',
    pickupLocationId: NORTH,
  });
  await db.execute(sql`
    update shipments set status = 'delivered', delivered_at = now() where order_id = ${o.orderId}`);
  const [r] = (await db.execute(sql`
    select o.order_no, oi.id as item from orders o join order_items oi on oi.order_id = o.id
     where o.id = ${o.orderId}`)) as unknown as { order_no: string; item: string }[];
  return { ...o, orderNo: r!.order_no, itemId: r!.item };
}

beforeAll(async () => {
  for (const k of ['shirt-22', 'shirt-24', 'shirt-26'])
    await setStock(k, { 'store-blr-north': 10, 'store-blr-south': 5 });
});
afterAll(() => handle.close());

describe('uniform size exchanges (D-167)', () => {
  it('holds the new size, collects the difference at the desk and blocks a return', async () => {
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const o = await deliveredShirt();
    const plan = await exchangeOptions(db, o.userId, o.orderNo, { pepper: PEPPER });
    const item = plan.items.find((i) => i.orderItemId === o.itemId)!;
    expect(item.maxQty).toBe(1);
    expect(plan.stores.map((s) => s.id)).toEqual(expect.arrayContaining([NORTH, SOUTH]));
    const big = item.sizes.find((s) => s.skuId === sku('shirt-26'))!;
    expect(big.diffPerUnitPaise).toBe(2_000); // ₹390 − ₹370
    expect(big.free[NORTH]).toBeGreaterThan(0);

    const before = await level('shirt-26');
    const r = await requestExchange(db, o.userId, {
      orderNo: o.orderNo,
      orderItemId: o.itemId,
      toSkuId: sku('shirt-26'),
      quantity: 1,
      locationId: NORTH,
      reason: 'too small',
    });
    expect(r.exchangeNo).toBe(`${o.orderNo}-X1`);
    expect((await returnableItems(db, { id: o.orderId }, new Date(), 7)).has(o.itemId)).toBe(false);
    expect(await level('shirt-26')).toEqual({ ...before, reserved: before.reserved + 1 });
    // Asked once: nothing left to exchange, and no return either.
    const again = await exchangeOptions(db, o.userId, o.orderNo, { pepper: PEPPER });
    expect(again.items).toEqual([]);
    expect(again.exchanges[0]).toMatchObject({ status: 'requested', toLabel: 'Size 26' });
    await expect(
      requestExchange(db, o.userId, {
        orderNo: o.orderNo,
        orderItemId: o.itemId,
        toSkuId: sku('shirt-22'),
        quantity: 1,
        locationId: NORTH,
      }),
    ).rejects.toMatchObject({ code: 'not_exchangeable' });

    const desk = await storeExchanges(staff, NORTH);
    expect(desk.open.map((x) => x.id)).toContain(r.id);
    // The dearer size needs the difference first.
    await expect(
      completeExchange(staff, PEPPER, { exchangeId: r.id, condition: 'resellable' }),
    ).rejects.toMatchObject({ code: 'payment_required' });
    const old24 = await level('shirt-24');
    const till0 = await tillExpected(
      db,
      NORTH,
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    );
    await completeExchange(staff, PEPPER, {
      exchangeId: r.id,
      condition: 'resellable',
      payment: { method: 'cash' },
    });
    expect(await level('shirt-26')).toEqual({
      onHand: before.onHand - 1,
      reserved: before.reserved,
    });
    expect((await level('shirt-24')).onHand).toBe(old24.onHand + 1);
    const till1 = await tillExpected(
      db,
      NORTH,
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
    );
    expect(till1.cashPaise - till0.cashPaise).toBe(2_000);
    expect(till1.exchangeCollections - till0.exchangeCollections).toBe(1);
    const [led] = (await db.execute(sql`
      select count(*)::int as n from inventory_movements where ref_type = 'exchange' and ref_id = ${r.id}`)) as unknown as {
      n: number;
    }[];
    expect(led!.n).toBe(3); // reservation, return, sale
    await expect(
      completeExchange(staff, PEPPER, {
        exchangeId: r.id,
        condition: 'resellable',
        payment: { method: 'cash' },
      }),
    ).rejects.toMatchObject({ code: 'not_open' });
  });

  it('leaves a credit note for a cheaper size, and walk-ins are done at once', async () => {
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const o = await deliveredShirt(2);
    const desk = await deskExchangeOptions(staff, NORTH, o.orderNo.toLowerCase());
    expect(desk!.stores.map((s) => s.id)).toEqual([NORTH]);
    const admin = await actor('admin@gurukulam.test');
    const month = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);
    const gst0 = await gstReturn(admin, { month });
    const damaged0 = await level('shirt-24');
    const out = await deskExchange(staff, PEPPER, {
      locationId: NORTH,
      orderNo: o.orderNo,
      orderItemId: o.itemId,
      toSkuId: sku('shirt-22'),
      quantity: 2,
      condition: 'damaged',
    });
    expect(out.differencePaise).toBe(-4_000);
    const gst1 = await gstReturn(admin, { month });
    expect(gst1.totals.returns.valuePaise - gst0.totals.returns.valuePaise).toBe(4_000);
    // Damaged items come back and are written off at once.
    expect((await level('shirt-24')).onHand).toBe(damaged0.onHand);
    const mine = await exchangeOptions(db, o.userId, o.orderNo, { pepper: PEPPER });
    const x = mine.exchanges[0]!;
    expect(x).toMatchObject({ status: 'completed', source: 'desk', differencePaise: -4_000 });
    expect(x.creditCode).toMatch(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
    const [credit] = (await db.execute(sql`
      select c.balance_paise::int as b, c.user_id, c.kind from store_credits c
        join size_exchanges x on x.credit_id = c.id where x.id = ${x.id}`)) as unknown as {
      b: number;
      user_id: string;
      kind: string;
    }[];
    expect(credit).toMatchObject({ b: 4_000, user_id: o.userId, kind: 'credit_note' });

    // Staff at another store can't do it here.
    const other = await actor('staff.gk-blr-s@gurukulam.test');
    await expect(deskExchangeOptions(other, NORTH, o.orderNo)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('releases the held size when the parent cancels or the hold runs out', async () => {
    const o = await deliveredShirt(2);
    const base = await level('shirt-22', SOUTH);
    const a = await requestExchange(db, o.userId, {
      orderNo: o.orderNo,
      orderItemId: o.itemId,
      toSkuId: sku('shirt-22'),
      quantity: 1,
      locationId: SOUTH,
    });
    const b = await requestExchange(db, o.userId, {
      orderNo: o.orderNo,
      orderItemId: o.itemId,
      toSkuId: sku('shirt-22'),
      quantity: 1,
      locationId: SOUTH,
    });
    expect((await level('shirt-22', SOUTH)).reserved).toBe(base.reserved + 2);
    await cancelMyExchange(db, o.userId, a.id);
    await expect(cancelMyExchange(db, o.userId, a.id)).rejects.toMatchObject({ code: 'not_open' });
    expect(
      await expireExchanges(db, new Date(Date.now() + 30 * 86_400_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await level('shirt-22', SOUTH)).toEqual(base);
    const plan = await exchangeOptions(db, o.userId, o.orderNo, { pepper: PEPPER });
    expect(plan.exchanges.map((x) => [x.id, x.status])).toEqual(
      expect.arrayContaining([
        [a.id, 'cancelled'],
        [b.id, 'expired'],
      ]),
    );
    expect(plan.items[0]!.maxQty).toBe(2);
  });

  it('refuses items outside the exchange window or without sizes', async () => {
    const o = await deliveredShirt();
    await db.execute(sql`
      update shipments set delivered_at = now() - interval '40 days' where order_id = ${o.orderId}`);
    expect((await exchangeOptions(db, o.userId, o.orderNo, { pepper: PEPPER })).items).toEqual([]);
    const pens = await placePaidOrder('Karnataka', '560094', {
      skuId: sku('pens-blue'),
      quantity: 1,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    await db.execute(
      sql`update shipments set status = 'delivered', delivered_at = now() where order_id = ${pens.orderId}`,
    );
    const [p] = (await db.execute(
      sql`select order_no from orders where id = ${pens.orderId}`,
    )) as unknown as {
      order_no: string;
    }[];
    expect((await exchangeOptions(db, pens.userId, p!.order_no, { pepper: PEPPER })).items).toEqual(
      [],
    );
    await expect(
      exchangeOptions(db, o.userId, p!.order_no, { pepper: PEPPER }),
    ).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
