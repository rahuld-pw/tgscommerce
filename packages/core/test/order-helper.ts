import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import { schema } from '@gk/db';
import { createFakeProvider, fakeCheckoutSignature } from '@gk/payments';
import { addToCart, startCheckout, verifyCheckoutCallback, viewCart } from '../src';
import { db } from './helpers';

const SECRET = 'test-fake-payments-secret';
export const PEPPER = 'test-pepper-0123456789abcdef0123456789';
export const payments = createFakeProvider({ secret: SECRET });
const key = () => randomUUID().replace(/-/g, '');

/** A new customer places and pays for one cart line; returns the order and the user. */
export async function placePaidOrder(
  state: string,
  pincode: string,
  line: Parameters<typeof addToCart>[2],
  now = new Date(),
): Promise<{ orderId: string; userId: string }> {
  const userId = randomUUID();
  const phone = `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.insert(schema.profiles).values({ id: userId, phone, fullName: 'Test Parent' });
  const [a] = await db
    .insert(schema.addresses)
    .values({ userId, name: 'Test Parent', phone, line1: '1 Road', city: 'X', state, pincode })
    .returning();
  await addToCart(db, { userId }, line);
  const view = await viewCart(db, { userId }, { pincode, now });
  expect(view.ready).toBe(true);
  const deps = { db, payments, pepper: PEPPER };
  const s = await startCheckout(deps, { userId, addressId: a!.id, idempotencyKey: key(), now });
  const paymentId = `pay_${key().slice(0, 14)}`;
  const r = await verifyCheckoutCallback(deps, userId, {
    sessionId: s.sessionId,
    providerOrderId: s.payment!.providerOrderId,
    providerPaymentId: paymentId,
    signature: fakeCheckoutSignature(SECRET, s.payment!.providerOrderId, paymentId),
  });
  expect(r.outcome).toBe('placed');
  return { orderId: r.orderId!, userId };
}
