import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  createFakeProvider,
  fakeCheckoutSignature,
  type PaymentProvider,
  type ProviderPaymentRecord,
} from '@gk/payments';
import {
  addToCart,
  getPaymentCheck,
  istParts,
  listPaymentChecks,
  runPaymentCheck,
  startCheckout,
  verifyCheckoutCallback,
  viewCart,
  yesterdayIst,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';

const SECRET = 'test-fake-payments-secret';
const PEPPER = 'test-pepper-0123456789abcdef0123456789';
const BOOK = sku('book-english-1');
const NORTH = loc('store-blr-north');
let fake: PaymentProvider;
const key = () => randomUUID().replace(/-/g, '');

/** The fake provider, with a payment list the test controls. */
const listing = (rows: () => ProviderPaymentRecord[]): PaymentProvider => ({
  ...fake,
  listPayments: async () => rows(),
  listRefunds: async () => [],
});

async function paidOrder() {
  const userId = randomUUID();
  const phone = `+9193${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Check Parent' });
  await addToCart(
    db,
    { userId },
    { skuId: BOOK, quantity: 1, fulfilment: 'pickup', pickupLocationId: NORTH },
  );
  const deps = { db, payments: fake, pepper: PEPPER };
  await viewCart(db, { userId }, { pincode: '560094' });
  const s = await startCheckout(deps, { userId, idempotencyKey: key() });
  const paymentId = `pay_${key().slice(0, 14)}`;
  const orderId = s.payment!.providerOrderId;
  const r = await verifyCheckoutCallback(deps, userId, {
    sessionId: s.sessionId,
    providerOrderId: orderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(SECRET, orderId, paymentId),
  });
  expect(r.outcome).toBe('placed');
  const [p] = (await db.execute(sql`
    select p.amount_paise::int as amount, o.order_no from payments p
      join orders o on o.id = p.order_id where p.provider_payment_id = ${paymentId}`)) as unknown as {
    amount: number;
    order_no: string;
  }[];
  return { paymentId, providerOrderId: orderId, amount: p!.amount, orderNo: p!.order_no };
}

beforeAll(async () => {
  fake = createFakeProvider({ secret: SECRET });
  await setStock('book-english-1', { 'store-blr-north': 20 });
});
afterAll(() => handle.close());

describe('daily payment check (D-161)', () => {
  it('checks yesterday by default and only our records when the provider cannot list', async () => {
    const now = new Date('2027-01-06T03:00:00Z'); // 08:30 IST
    expect(yesterdayIst(now)).toBe('2027-01-05');
    const r = await runPaymentCheck(db, { provider: fake, now, date: '2027-01-05' });
    expect(r).toMatchObject({ checkDate: '2027-01-05', providerChecked: false, provider: 'fake' });
    expect(['ok', 'issues']).toContain(r.status);
    expect(r.summary).toMatchObject({ theirCapturedCount: null });
  });

  it('flags payments missing on either side and amounts that differ', async () => {
    const mine = await paidOrder();
    const today = istParts(new Date()).date;
    const at = new Date();
    const theirs = (amount: number): ProviderPaymentRecord[] => [
      {
        id: mine.paymentId,
        orderId: mine.providerOrderId,
        amountPaise: amount,
        amountRefundedPaise: 0,
        status: 'captured',
        method: 'upi',
        createdAt: at,
      },
      {
        id: 'pay_ghost_' + key().slice(0, 8),
        orderId: 'order_ghost',
        amountPaise: 4200,
        amountRefundedPaise: 0,
        status: 'captured',
        method: 'card',
        createdAt: at,
      },
    ];

    // Matching amount: our payment is fine; the provider's extra one is missing here.
    let rows = theirs(mine.amount);
    const ok = await runPaymentCheck(db, { provider: listing(() => rows), date: today });
    expect(ok.providerChecked).toBe(true);
    const about = (ref: string) => ok.issues.filter((i) => i.ref === ref);
    expect(about(mine.paymentId)).toEqual([]);
    expect(about(rows[1]!.id)).toEqual([
      expect.objectContaining({ kind: 'missing_here', theirPaise: 4200 }),
    ]);
    expect(ok.status).toBe('issues');
    expect(ok.summary).toMatchObject({ theirCapturedCount: 2 });

    // The provider says a different amount.
    rows = theirs(mine.amount + 100);
    const bad = await runPaymentCheck(db, { provider: listing(() => rows), date: today });
    expect(bad.issues.filter((i) => i.ref === mine.paymentId)).toEqual([
      expect.objectContaining({
        kind: 'amount_mismatch',
        orderNo: mine.orderNo,
        ourPaise: mine.amount,
        theirPaise: mine.amount + 100,
      }),
    ]);

    // The provider has no record of it at all.
    rows = [];
    const gone = await runPaymentCheck(db, { provider: listing(() => rows), date: today });
    expect(gone.issues.filter((i) => i.ref === mine.paymentId)).toEqual([
      expect.objectContaining({ kind: 'missing_at_provider', orderNo: mine.orderNo }),
    ]);

    // Admins see the runs, newest first.
    const admin = await actor('admin@gurukulam.test');
    const list = await listPaymentChecks(admin);
    expect(list[0]!.id).toBe(gone.id);
    expect((await getPaymentCheck(admin, bad.id)).issueCount).toBe(bad.issues.length);
  });

  it('records a failed run when the provider errors', async () => {
    const broken: PaymentProvider = {
      ...fake,
      listPayments: async () => {
        throw new Error('Razorpay is down');
      },
      listRefunds: async () => [],
    };
    const r = await runPaymentCheck(db, { provider: broken, date: '2027-01-05' });
    expect(r).toMatchObject({ status: 'failed', error: 'Razorpay is down' });
  });

  it('is for admins only', async () => {
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    await expect(listPaymentChecks(manager)).rejects.toThrow();
  });
});
