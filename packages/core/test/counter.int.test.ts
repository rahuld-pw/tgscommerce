import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  counterLookup,
  counterQuote,
  counterSale,
  counterSales,
  type FulfilmentActor,
  type FulfilmentDeps,
  setSkuBarcode,
  tillExpected,
  WALKIN_USER_ID,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { PEPPER, payments } from './order-helper';

const NORTH = loc('store-blr-north');
const deps: FulfilmentDeps = { db, payments, pepper: PEPPER };
const key = () => randomUUID().replace(/-/g, '');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const asUser = async (email: string): Promise<FulfilmentActor & { kind: 'user' }> => ({
  kind: 'user',
  user: (await actor(email)).actor,
});
const onHand = async (k: string) => {
  const [r] = (await db.execute(sql`
    select on_hand::int as n, reserved::int as r from inventory_levels
     where sku_id = ${sku(k)} and location_id = ${NORTH}`)) as unknown as {
    n: number;
    r: number;
  }[];
  return { onHand: Number(r?.n ?? 0), reserved: Number(r?.r ?? 0) };
};

beforeAll(async () => {
  await setStock('pencils-hb', { 'store-blr-north': 40 });
  await setStock('shirt-24', { 'store-blr-north': 5 });
});
afterAll(() => handle.close());

describe('counter sales (D-173)', () => {
  it('finds items, prices the bill and rings up a cash sale as a delivered order', async () => {
    const staffCtx = await actor('staff.gk-blr-n@gurukulam.test');
    const staff = await asUser('staff.gk-blr-n@gurukulam.test');
    const found = await counterLookup(staffCtx, NORTH, 'pencils-hb');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ skuId: sku('pencils-hb'), free: 40 });

    const bill = await counterQuote(staffCtx, NORTH, [
      { skuId: sku('pencils-hb'), quantity: 2 },
      { skuId: sku('pencils-hb'), quantity: 1 },
      { skuId: sku('shirt-24'), quantity: 1 },
    ]);
    expect(bill.lines).toHaveLength(2);
    expect(bill.lines.find((l) => l.skuId === sku('pencils-hb'))!.quantity).toBe(3);
    expect(bill.short).toEqual([]);
    expect(bill.totalPaise).toBe(bill.lines.reduce((a, l) => a + l.netPaise, 0));

    const till0 = await tillExpected(db, NORTH, today());
    const before = await onHand('pencils-hb');
    const k = key();
    const sale = await counterSale(deps, staff, {
      locationId: NORTH,
      lines: [
        { skuId: sku('pencils-hb'), quantity: 3 },
        { skuId: sku('shirt-24'), quantity: 1 },
      ],
      payment: { method: 'cash', tenderedPaise: bill.totalPaise + 5_000 },
      expectedTotalPaise: bill.totalPaise,
      idempotencyKey: k,
    });
    expect(sale.totalPaise).toBe(bill.totalPaise);
    expect(sale.changePaise).toBe(5_000);
    expect(await onHand('pencils-hb')).toEqual({
      onHand: before.onHand - 3,
      reserved: before.reserved,
    });

    const [o] = (await db.execute(sql`
      select o.status, o.channel, o.user_id, s.status as ship, s.mode,
             (select count(*)::int from invoices i where i.shipment_id = s.id) as invoices,
             (select count(*)::int from verification_codes v where v.shipment_id = s.id) as codes,
             (select count(*)::int from notifications n where n.payload->>'orderNo' = o.order_no) as notices
        from orders o join shipments s on s.order_id = o.id
       where o.order_no = ${sale.orderNo}`)) as unknown as Record<string, unknown>[];
    expect(o).toMatchObject({
      status: 'delivered',
      channel: 'counter',
      user_id: WALKIN_USER_ID,
      ship: 'delivered',
      mode: 'pickup',
      invoices: 1,
      codes: 0,
      notices: 0,
    });
    const till = await tillExpected(db, NORTH, today());
    expect(till.cashPaise - till0.cashPaise).toBe(bill.totalPaise);

    // A double tap returns the same sale.
    const again = await counterSale(deps, staff, {
      locationId: NORTH,
      lines: [{ skuId: sku('pencils-hb'), quantity: 3 }],
      payment: { method: 'cash' },
      idempotencyKey: k,
    });
    expect(again.orderNo).toBe(sale.orderNo);
    const day = await counterSales(staffCtx, NORTH, today());
    expect(day.rows.filter((r) => r.orderNo === sale.orderNo)).toHaveLength(1);
    expect(day.cashPaise).toBeGreaterThanOrEqual(bill.totalPaise);
  });

  it('links a customer by mobile and sends the bill; refuses short stock, UPI without a reference and other stores', async () => {
    const staff = await asUser('staff.gk-blr-n@gurukulam.test');
    const phone = `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const sale = await counterSale(deps, staff, {
      locationId: NORTH,
      lines: [{ skuId: sku('pencils-hb'), quantity: 1 }],
      payment: { method: 'upi', reference: '412345678901' },
      customer: { phone, name: 'Counter Parent' },
      idempotencyKey: key(),
    });
    const [u] = (await db.execute(sql`
      select p.full_name, p.phone,
             (select count(*)::int from notifications n
               where n.user_id = p.id and n.template_key = 'counter.receipt') as receipts
        from orders o join profiles p on p.id = o.user_id where o.order_no = ${sale.orderNo}`)) as unknown as {
      full_name: string;
      phone: string;
      receipts: number;
    }[];
    expect(u).toMatchObject({ full_name: 'Counter Parent', phone: `+91${phone}` });
    expect(u!.receipts).toBeGreaterThanOrEqual(1);

    await expect(
      counterSale(deps, staff, {
        locationId: NORTH,
        lines: [{ skuId: sku('shirt-24'), quantity: 50 }],
        payment: { method: 'cash' },
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: 'insufficient_stock' });
    await expect(
      counterSale(deps, staff, {
        locationId: NORTH,
        lines: [{ skuId: sku('pencils-hb'), quantity: 1 }],
        payment: { method: 'upi' },
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: 'payment_required' });
    const south = await asUser('staff.gk-blr-s@gurukulam.test');
    await expect(
      counterSale(deps, south, {
        locationId: NORTH,
        lines: [{ skuId: sku('pencils-hb'), quantity: 1 }],
        payment: { method: 'cash' },
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    // Barcodes: managers set them, the scanner finds the item by it.
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    const code = `89${String(Math.floor(Math.random() * 1e11)).padStart(11, '0')}`;
    await setSkuBarcode(manager, NORTH, sku('pencils-hb'), code);
    const hit = await counterLookup(manager, NORTH, code);
    expect(hit.map((h) => h.skuId)).toEqual([sku('pencils-hb')]);
    await expect(
      setSkuBarcode(await actor('staff.gk-blr-n@gurukulam.test'), NORTH, sku('shirt-24'), code),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await setSkuBarcode(manager, NORTH, sku('pencils-hb'), null);
  });
});
