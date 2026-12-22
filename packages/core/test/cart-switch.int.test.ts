import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  addToCart,
  type CartOwner,
  cartItems,
  deliveryCodeFrom,
  deliveryQrPayload,
  DomainError,
  findCart,
  switchCartFulfilment,
  viewCart,
} from '../src';
import { db, handle } from './helpers';

// Bengaluru North has a pickup store (GK-BLR-N) and the Class 11 Physics book in stock there.
const PINCODE = '560094';
let physics = '';
const owner: CartOwner = { guestToken: `switch-${randomUUID()}` };

beforeAll(async () => {
  const [r] =
    (await db.execute(sql`select s.id::text from skus s join products p on p.id = s.product_id
    where p.slug = 'book-physics-11' and s.active limit 1`)) as unknown as { id: string }[];
  physics = r!.id;
});
afterAll(async () => {
  await db.execute(sql`delete from carts where guest_token = ${owner.guestToken}`);
  await handle.close();
});

const lines = async () => cartItems(db, (await findCart(db, owner))!.id);

describe('pickup first (D-125)', () => {
  it('moves store-stocked lines to pickup and back, and prices the other way', async () => {
    await addToCart(db, owner, { skuId: physics, quantity: 2, fulfilment: 'delivery' });
    let view = await viewCart(db, owner, { pincode: PINCODE });
    expect(view.lines[0]!.problem).toBeNull();
    // On delivery: offered pickup, which leaves no delivery fee.
    expect(view.switchOptions.toPickup).toEqual({ lines: 1, shippingPaise: 0 });
    expect(view.switchOptions.toDelivery).toBeNull();

    expect(await switchCartFulfilment(db, owner, { to: 'pickup', pincode: PINCODE })).toEqual({
      moved: 1,
      kept: 0,
    });
    const [l] = await lines();
    expect(l!.fulfilment).toBe('pickup');
    expect(l!.pickupLocationId).not.toBeNull();
    expect(l!.quantity).toBe(2);

    view = await viewCart(db, owner, { pincode: PINCODE });
    expect(view.quote!.totals.shippingPaise).toBe(0);
    expect(view.switchOptions.toPickup).toBeNull();
    // On pickup: offered delivery with the fee the cart would then cost.
    const toDelivery = view.switchOptions.toDelivery!;
    expect(toDelivery.lines).toBe(1);
    expect(toDelivery.shippingPaise).toBeGreaterThanOrEqual(0);

    expect(await switchCartFulfilment(db, owner, { to: 'delivery', pincode: PINCODE })).toEqual({
      moved: 1,
      kept: 0,
    });
    expect((await lines())[0]!.fulfilment).toBe('delivery');
    view = await viewCart(db, owner, { pincode: PINCODE });
    expect(view.quote!.totals.shippingPaise).toBe(toDelivery.shippingPaise);
  });

  it('keeps a line on delivery when no city store has the quantity', async () => {
    await db.execute(sql`delete from cart_items where cart_id in
      (select id from carts where guest_token = ${owner.guestToken})`);
    await addToCart(db, owner, { skuId: physics, quantity: 99, fulfilment: 'delivery' });
    expect(await switchCartFulfilment(db, owner, { to: 'pickup', pincode: PINCODE })).toEqual({
      moved: 0,
      kept: 1,
    });
    expect((await lines())[0]!.fulfilment).toBe('delivery');
  });
});

describe('delivery QR (D-126)', () => {
  it('reads the code from this shipment’s QR, refuses another’s, accepts typed codes', () => {
    expect(deliveryCodeFrom(deliveryQrPayload('GK-S-100', '123456'), 'GK-S-100')).toBe('123456');
    expect(deliveryCodeFrom('gkdeliver:gk-s-100:123456', 'GK-S-100')).toBe('123456');
    expect(deliveryCodeFrom(' 12 34 56 ', 'GK-S-100')).toBe('123456');
    expect(() => deliveryCodeFrom('GKDELIVER:GK-S-200:123456', 'GK-S-100')).toThrow(DomainError);
  });
});
