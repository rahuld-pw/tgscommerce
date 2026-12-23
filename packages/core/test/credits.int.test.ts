import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature, type PaymentProvider } from '@gk/payments';
import { sid } from '@gk/seed';
import {
  addToCart,
  cancelCheckout,
  cancelOrder,
  checkCredit,
  creditBalanceMismatches,
  creditDetail,
  expireReservations,
  issueCredit,
  startCheckout,
  verifyCheckoutCallback,
  voidCredit,
} from '../src';
import { actor, db, handle, setStock, sku, WED_10AM } from './helpers';

const SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
let payments: PaymentProvider;
let refunds: { amountPaise: number }[] = [];
const deps = () => ({ db, payments, pepper: PEPPER });
const key = () => randomUUID().replace(/-/g, '');

async function customer() {
  const userId = randomUUID();
  const phone = `+9193${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Credit Parent' });
  const [a] = await db
    .insert(schema.addresses)
    .values({
      userId,
      name: 'Credit Parent',
      phone,
      line1: '1 MG Road',
      city: 'Bengaluru',
      state: 'Karnataka',
      pincode: '560094',
    })
    .returning();
  return { userId, addressId: a!.id };
}
async function balance(id: string) {
  const [c] = await db
    .select({ b: schema.storeCredits.balancePaise })
    .from(schema.storeCredits)
    .where(sql`${schema.storeCredits.id} = ${id}`);
  return c!.b;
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

beforeAll(async () => {
  const real = createFakeProvider({ secret: SECRET });
  payments = {
    ...real,
    async refund(input) {
      refunds.push({ amountPaise: input.amountPaise });
      return real.refund(input);
    },
  };
  await setStock('eraser', { 'store-blr-north': 200, 'cwh-blr': 200 });
});
afterAll(() => handle.close());

describe('gift cards and credit notes (D-158)', () => {
  it('pays part of an order, refunds onto the card first, then the rest online', async () => {
    const admin = await actor('admin@gurukulam.test');
    const card = await issueCredit(admin, PEPPER, { kind: 'gift_card', amountPaise: 5000 });
    expect(card.code).toMatch(/^[A-Z2-9]{16}$/);
    const { userId, addressId } = await customer();
    const spaced = card.code.match(/.{4}/g)!.join('-').toLowerCase();
    expect(await checkCredit(db, PEPPER, { code: spaced, userId })).toMatchObject({
      kind: 'gift_card',
      balancePaise: 5000,
      last4: card.code.slice(-4),
    });
    await expect(checkCredit(db, PEPPER, { code: 'ABCD-ABCD-ABCD-ABCD', userId })).rejects.toThrow(
      /not valid/,
    );

    await addToCart(db, { userId }, { skuId: sku('eraser'), quantity: 20 });
    const s = await startCheckout(deps(), {
      userId,
      addressId,
      idempotencyKey: key(),
      creditCode: spaced,
      now: WED_10AM,
    });
    expect(s.creditPaise).toBe(5000);
    expect(s.payment!.amountPaise).toBe(s.totalPaise - 5000);
    expect(await balance(card.id)).toBe(0);
    const paid = await pay(userId, s.sessionId, s.payment!.providerOrderId);
    expect(paid.outcome).toBe('placed');

    refunds = [];
    await cancelOrder(
      { db, payments, pepper: PEPPER },
      { kind: 'user', user: { userId, roles: [{ role: 'customer', locationId: null }] } },
      { orderNo: paid.orderNo!, reason: 'changed mind' },
    );
    expect(await balance(card.id)).toBe(5000);
    expect(refunds).toEqual([{ amountPaise: s.totalPaise - 5000 }]);
    const rows = (await db.execute(sql`
      select method, amount_paise::int as amount, status::text from refunds
       where order_id = ${paid.orderId} order by method`)) as unknown as unknown[];
    expect(rows).toEqual([
      { method: 'credit', amount: 5000, status: 'processed' },
      { method: 'provider', amount: s.totalPaise - 5000, status: expect.any(String) },
    ]);
    const detail = await creditDetail(admin, PEPPER, card.id);
    expect(detail!.code).toBe(card.code.match(/.{4}/g)!.join('-'));
    expect(detail!.moves.map((m) => [m.kind, m.amountPaise])).toEqual([
      ['issue', 5000],
      ['hold', -5000],
      ['refund', 5000],
    ]);
    expect(detail!.moves[2]!.orderNo).toBe(paid.orderNo);
  });

  it('covers a whole order with no online payment; abandoning gives the hold back', async () => {
    const admin = await actor('admin@gurukulam.test');
    const card = await issueCredit(admin, PEPPER, { kind: 'gift_card', amountPaise: 1_000_000 });
    const { userId, addressId } = await customer();
    await addToCart(db, { userId }, { skuId: sku('eraser'), quantity: 2 });
    const s = await startCheckout(deps(), {
      userId,
      addressId,
      idempotencyKey: key(),
      creditCode: card.code,
      now: WED_10AM,
    });
    expect(s.status).toBe('paid');
    expect(s.payment).toBeNull();
    expect(s.orderNo).toMatch(/^GK-/);
    expect(await balance(card.id)).toBe(1_000_000 - s.totalPaise);

    await addToCart(db, { userId }, { skuId: sku('eraser'), quantity: 2 });
    const before = await balance(card.id);
    // A card can't be used with pay-later modes.
    await expect(
      startCheckout(deps(), {
        userId,
        addressId,
        idempotencyKey: key(),
        creditCode: card.code,
        paymentMode: 'cod',
        now: WED_10AM,
      }),
    ).rejects.toThrow(/only when paying online/);
    expect(await balance(card.id)).toBe(before);
  });

  it('releases on expiry, holds again for a late payment', async () => {
    const admin = await actor('admin@gurukulam.test');
    const card = await issueCredit(admin, PEPPER, { kind: 'gift_card', amountPaise: 3000 });
    const { userId, addressId } = await customer();
    await addToCart(db, { userId }, { skuId: sku('eraser'), quantity: 20 });
    const s = await startCheckout(deps(), {
      userId,
      addressId,
      idempotencyKey: key(),
      creditCode: card.code,
      now: WED_10AM,
    });
    expect(await balance(card.id)).toBe(0);
    // Lapse only this session (other test files hold live reservations in the same database).
    await db.execute(sql`update stock_reservations set expires_at = now() - interval '1 minute'
                          where checkout_session_id = ${s.sessionId}`);
    await db.execute(sql`update checkout_sessions set expires_at = now() - interval '1 minute'
                          where id = ${s.sessionId}`);
    await expireReservations(db, { now: new Date() });
    expect(await balance(card.id)).toBe(3000);
    const late = await pay(userId, s.sessionId, s.payment!.providerOrderId);
    expect(late.outcome).toBe('placed');
    expect(await balance(card.id)).toBe(0);

    // Abandoned with a card held: the hold comes back.
    const card2 = await issueCredit(admin, PEPPER, { kind: 'gift_card', amountPaise: 3000 });
    await addToCart(db, { userId }, { skuId: sku('eraser'), quantity: 20 });
    const s2 = await startCheckout(deps(), {
      userId,
      addressId,
      idempotencyKey: key(),
      creditCode: card2.code,
      now: WED_10AM,
    });
    expect(await balance(card2.id)).toBe(0);
    await cancelCheckout(deps(), userId, s2.sessionId);
    expect(await balance(card2.id)).toBe(3000);
  });

  it('school and customer scope, void, and a ledger that adds up', async () => {
    const admin = await actor('admin@gurukulam.test');
    const a = await customer();
    const b = await customer();
    const note = await issueCredit(admin, PEPPER, {
      kind: 'credit_note',
      amountPaise: 2000,
      userId: a.userId,
      schoolId: sid('school-blr-north'),
      note: 'Fee adjustment',
    });
    await expect(checkCredit(db, PEPPER, { code: note.code, userId: b.userId })).rejects.toThrow(
      /another account/,
    );
    // An eraser is not on that school's lists.
    await addToCart(db, { userId: a.userId }, { skuId: sku('eraser'), quantity: 1 });
    await expect(
      startCheckout(deps(), {
        userId: a.userId,
        addressId: a.addressId,
        idempotencyKey: key(),
        creditCode: note.code,
        now: WED_10AM,
      }),
    ).rejects.toThrow(/another school/);
    expect(await balance(note.id)).toBe(2000);

    await voidCredit(admin, note.id, 'issued by mistake');
    await expect(checkCredit(db, PEPPER, { code: note.code, userId: a.userId })).rejects.toThrow(
      /cancelled/,
    );
    expect(await balance(note.id)).toBe(0);
    const staff = await actor('staff.blr-n@gurukulam.test').catch(() => null);
    if (staff)
      await expect(
        issueCredit(staff, PEPPER, { kind: 'gift_card', amountPaise: 100 }),
      ).rejects.toThrow(/permission/);
    expect(await creditBalanceMismatches(db)).toEqual([]);
  });
});
