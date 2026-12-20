import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  addToCart,
  cartQuantities,
  type CartOwner,
  DomainError,
  quickAddToCart,
  quickRemoveFromCart,
} from '../src';
import { db, handle } from './helpers';

let eraser = '';
let shirt = '';
const owner: CartOwner = { guestToken: `quick-${randomUUID()}` };

beforeAll(async () => {
  const one = async (slug: string) =>
    (
      (await db.execute(sql`select s.id::text from skus s join products p on p.id = s.product_id
      where p.slug = ${slug} and s.active order by s.sort limit 1`)) as unknown as { id: string }[]
    )[0]!.id;
  eraser = await one('eraser');
  shirt = await one('uniform-shirt');
});
afterAll(async () => {
  await db.execute(sql`delete from carts where guest_token = ${owner.guestToken}`);
  await handle.close();
});

describe('quick add and remove', () => {
  it('adds, grows the same line, shrinks and removes', async () => {
    expect(await cartQuantities(db, owner)).toEqual({});
    expect((await quickAddToCart(db, owner, { skuId: eraser, pincode: null }))[eraser]).toBe(1);
    expect((await quickAddToCart(db, owner, { skuId: eraser, pincode: null }))[eraser]).toBe(2);
    const lines = (await db.execute(sql`select count(*)::int as n from cart_items i
      join carts c on c.id = i.cart_id where c.guest_token = ${owner.guestToken}`)) as unknown as {
      n: number;
    }[];
    expect(lines[0]!.n).toBe(1);
    expect((await quickRemoveFromCart(db, owner, eraser))[eraser]).toBe(1);
    expect((await quickRemoveFromCart(db, owner, eraser))[eraser]).toBeUndefined();
    // Removing what is not in the cart is a no-op.
    expect(await quickRemoveFromCart(db, owner, eraser)).toEqual({});
  });

  it('counts every line of a SKU together', async () => {
    await addToCart(db, owner, { skuId: shirt, quantity: 2, fulfilment: 'delivery' });
    const q = await quickAddToCart(db, owner, { skuId: shirt, pincode: null });
    expect(q[shirt]).toBe(3);
  });

  it('refuses an item that cannot reach the pincode', async () => {
    await expect(
      quickAddToCart(db, owner, { skuId: eraser, pincode: '999999' }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});
