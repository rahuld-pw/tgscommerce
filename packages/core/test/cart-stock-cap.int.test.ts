import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  addToCart,
  type CartOwner,
  cartItems,
  DomainError,
  findCart,
  quickAddToCart,
  updateCartItem,
  viewCart,
} from '../src';
import { db, handle, loc, setStock, sku, WED_10AM } from './helpers';

// Bengaluru North: pickup at GK-BLR-N, delivery from the stores and the warehouse (D-207).
const PINCODE = '560094';
const owner: CartOwner = { guestToken: `cap-${randomUUID()}` };

afterAll(async () => {
  await db.execute(sql`delete from carts where guest_token = ${owner.guestToken}`);
  await setStock('eraser', { 'store-blr-north': 20, 'cwh-blr': 50 });
  await handle.close();
});

const qty = async () => (await cartItems(db, (await findCart(db, owner))!.id))[0]!.quantity;

describe('cart quantity is held to the stock (D-207)', () => {
  it('lowers an add to what is left and refuses more once it is all in the cart', async () => {
    await setStock('eraser', { 'store-blr-north': 3 });
    const r = await addToCart(db, owner, {
      skuId: sku('eraser'),
      quantity: 5,
      fulfilment: 'pickup',
      pickupLocationId: loc('store-blr-north'),
      pincode: PINCODE,
    });
    expect(r.limitedTo).toBe(3);
    expect(await qty()).toBe(3);
    await expect(
      addToCart(db, owner, {
        skuId: sku('eraser'),
        quantity: 1,
        fulfilment: 'pickup',
        pickupLocationId: loc('store-blr-north'),
        pincode: PINCODE,
      }),
    ).rejects.toMatchObject({ code: 'not_enough_stock' });
    await expect(
      quickAddToCart(db, owner, { skuId: sku('eraser'), pincode: PINCODE }),
    ).rejects.toBeInstanceOf(DomainError);
    expect(await qty()).toBe(3);

    const view = await viewCart(db, owner, { pincode: PINCODE, now: WED_10AM });
    expect(view.lines[0]!.problem).toBeNull();
    expect(view.lines[0]!.maxQuantity).toBe(3);
  });

  it('caps a quantity change, and lets a smaller one through', async () => {
    const line = (await cartItems(db, (await findCart(db, owner))!.id))[0]!;
    await expect(
      updateCartItem(db, owner, line.id, { quantity: 4, pincode: PINCODE }),
    ).rejects.toMatchObject({ code: 'not_enough_stock' });
    expect(
      (await updateCartItem(db, owner, line.id, { quantity: 2, pincode: PINCODE })).limitedTo,
    ).toBeNull();
    await setStock('eraser', { 'store-blr-north': 6 });
    expect(
      (await updateCartItem(db, owner, line.id, { quantity: 9, pincode: PINCODE })).limitedTo,
    ).toBe(6);
    expect(await qty()).toBe(6);
  });

  it('refuses an item that is sold out everywhere', async () => {
    await db.execute(sql`delete from carts where guest_token = ${owner.guestToken}`);
    await setStock('eraser', {});
    await expect(
      addToCart(db, owner, {
        skuId: sku('eraser'),
        quantity: 1,
        fulfilment: 'delivery',
        pincode: PINCODE,
      }),
    ).rejects.toMatchObject({ code: 'out_of_stock' });
  });
});
