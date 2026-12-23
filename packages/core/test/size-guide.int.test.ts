import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import { sizeSuggestions } from '../src';
import { db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

const NORTH = loc('store-blr-north');

beforeAll(async () => {
  await setStock('shirt-24', { 'store-blr-north': 10 });
});
afterAll(() => handle.close());

describe('size suggestions from past orders (D-172)', () => {
  it('suggests one size up for a shirt bought ten months ago', async () => {
    const o = await placePaidOrder('Karnataka', '560094', {
      skuId: sku('shirt-24'),
      quantity: 1,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    const [p] = (await db.execute(sql`
      select k.product_id from skus k where k.id = ${sku('shirt-24')}`)) as unknown as {
      product_id: string;
    }[];
    const fresh = await sizeSuggestions(db, o.userId, p!.product_id);
    expect(fresh[0]).toMatchObject({ skuId: sku('shirt-24'), size: '24', stepUp: false });

    await db.execute(sql`
      update orders set placed_at = now() - interval '10 months' where id = ${o.orderId}`);
    const later = await sizeSuggestions(db, o.userId, p!.product_id);
    expect(later[0]).toMatchObject({
      skuId: sku('shirt-26'),
      size: '26',
      fromSize: '24',
      stepUp: true,
    });

    // Products without sizes, and other shoppers, get nothing.
    const [book] = (await db.execute(sql`
      select product_id from skus where id = ${sku('book-english-1')}`)) as unknown as {
      product_id: string;
    }[];
    expect(await sizeSuggestions(db, o.userId, book!.product_id)).toEqual([]);
    const other = await placePaidOrder('Karnataka', '560094', {
      skuId: sku('book-english-1'),
      quantity: 1,
      fulfilment: 'pickup',
      pickupLocationId: NORTH,
    });
    expect(await sizeSuggestions(db, other.userId, p!.product_id)).toEqual([]);
  });
});
