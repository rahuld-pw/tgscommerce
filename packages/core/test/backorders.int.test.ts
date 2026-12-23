import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature, type PaymentProvider } from '@gk/payments';
import {
  addToCart,
  backorderDemand,
  invalidateCatalogMeta,
  receiveStock,
  runBackorderFill,
  startCheckout,
  verifyCheckoutCallback,
  viewCart,
} from '../src';
import { actor, db, handle, loc, setStock, sku, WED_10AM } from './helpers';

const SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const NORTH = loc('store-blr-north');
const BOOK = sku('book-mathematics-1');
let payments: PaymentProvider;
const deps = () => ({ db, payments, pepper: PEPPER });
const key = () => randomUUID().replace(/-/g, '');

async function customer() {
  const userId = randomUUID();
  const phone = `+9192${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Backorder Parent' });
  return userId;
}
async function pay(userId: string, sessionId: string, providerOrderId: string) {
  const paymentId = `pay_${key().slice(0, 14)}`;
  return verifyCheckoutCallback(deps(), userId, {
    sessionId,
    providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(SECRET, providerOrderId, paymentId),
  });
}
async function shipments(orderId: string) {
  return (await db.execute(sql`
    select s.id, s.status::text as status, s.shipment_no,
           sum(si.quantity)::int as qty, sum(si.held_qty)::int as held
      from shipments s join shipment_items si on si.shipment_id = s.id
     where s.order_id = ${orderId} group by s.id order by s.shipment_no`)) as unknown as {
    id: string;
    status: string;
    qty: number;
    held: number;
  }[];
}
async function free(location: string) {
  const [r] = (await db.execute(sql`
    select (on_hand - reserved)::int as free from inventory_levels
     where sku_id = ${BOOK} and location_id = ${location}`)) as unknown as { free: number }[];
  return r?.free ?? 0;
}

beforeAll(async () => {
  payments = createFakeProvider({ secret: SECRET });
  await db.execute(sql`update skus set backorder_days = 5 where id = ${BOOK}`);
  invalidateCatalogMeta();
});
afterAll(async () => {
  await db.execute(sql`update skus set backorder_days = null where id = ${BOOK}`);
  invalidateCatalogMeta();
  await handle.close();
});

describe('back-orders split by readiness (D-160)', () => {
  it('collects what is on the shelf now and holds the rest until stock arrives', async () => {
    await setStock('book-mathematics-1', { 'store-blr-north': 1, 'cwh-blr': 0 });
    const userId = await customer();
    await addToCart(
      db,
      { userId },
      { skuId: BOOK, quantity: 3, fulfilment: 'pickup', pickupLocationId: NORTH },
    );
    const view = await viewCart(db, { userId }, { pincode: '560094', now: WED_10AM });
    expect(view.ready).toBe(true);
    const ships = view.plan!.shipments;
    expect(ships.map((s) => [s.key.endsWith(':backorder'), s.backorder ?? false])).toEqual([
      [false, false],
      [true, true],
    ]);
    // The back-order is collected later: the lead time is added to the ready date.
    expect(ships[1]!.readyDate! > ships[0]!.readyDate!).toBe(true);

    // Back-orders must be paid online.
    await expect(
      startCheckout(deps(), {
        userId,
        idempotencyKey: key(),
        paymentMode: 'pay_at_store',
        now: WED_10AM,
      }),
    ).rejects.toThrow();

    const s = await startCheckout(deps(), { userId, idempotencyKey: key(), now: WED_10AM });
    // Only the unit on the shelf is reserved; one payment covers all three.
    expect(await free(NORTH)).toBe(0);
    const paid = await pay(userId, s.sessionId, s.payment!.providerOrderId);
    expect(paid.outcome).toBe('placed');
    expect(await shipments(paid.orderId!)).toMatchObject([
      { status: 'confirmed', qty: 1, held: 1 },
      { status: 'awaiting_stock', qty: 2, held: 0 },
    ]);
    const demand = await backorderDemand(db, { locationId: NORTH });
    expect(demand.find((d) => d.skuId === BOOK)).toMatchObject({ units: 2, shipments: 1 });

    // One unit arrives: held, still waiting. Then two more: confirmed, one left on the shelf.
    const manager = await actor('admin@gurukulam.test');
    const [{ sku_code }] = (await db.execute(
      sql`select sku_code from skus where id = ${BOOK}`,
    )) as unknown as [{ sku_code: string }];
    const receive = (quantity: number) =>
      receiveStock(manager, {
        locationId: NORTH,
        supplierName: 'Back-order Books',
        lines: [{ skuCode: sku_code, quantity, unitCostPaise: 10000 }],
      });
    await receive(1);
    expect((await shipments(paid.orderId!))[1]).toMatchObject({
      status: 'awaiting_stock',
      held: 1,
    });
    expect(await free(NORTH)).toBe(0);
    await receive(2);
    expect((await shipments(paid.orderId!))[1]).toMatchObject({ status: 'confirmed', held: 2 });
    expect(await free(NORTH)).toBe(1);
    const notes = (await db.execute(sql`
      select count(*)::int as n from notifications
       where user_id = ${userId} and template_key = 'shipment.backorder_arrived'`)) as unknown as [
      { n: number },
    ];
    expect(notes[0].n).toBeGreaterThan(0);
    // Nothing is left for the job to do.
    expect((await runBackorderFill(db)).units).toBe(0);
  });

  it('charges no delivery fee for the back-ordered part', async () => {
    await setStock('book-mathematics-1', { 'store-blr-north': 0, 'cwh-blr': 0 });
    const userId = await customer();
    await addToCart(db, { userId }, { skuId: BOOK, quantity: 2, fulfilment: 'delivery' });
    const view = await viewCart(db, { userId }, { pincode: '560094', now: WED_10AM });
    expect(view.ready).toBe(true);
    const ships = view.plan!.shipments;
    expect(ships).toHaveLength(1);
    expect(ships[0]!.backorder).toBe(true);
    expect(view.quote!.shipments[0]!.chargedPaise).toBe(0);
  });
});
