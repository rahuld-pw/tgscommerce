import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  addBooklistToCart,
  cancelPreorder,
  createPreorder,
  expirePacks,
  packAheadBoard,
  packedPreorders,
  packPreorder,
  unpackPreorder,
} from '../src';
import { sid } from '@gk/seed';
import { actor, db, handle, loc, setStock, sku } from './helpers';

const CLASS1 = sid('booklist:blr-north-1');
const NORTH = loc('store-blr-north');
const KEYS = ['book-english-1', 'book-hindi-1'];

const reserved = async (key: string) =>
  Number(
    (
      (await db.execute(sql`
        select reserved from inventory_levels
         where sku_id = ${sku(key)} and location_id = ${NORTH}`)) as unknown as {
        reserved: number;
      }[]
    )[0]?.reserved ?? 0,
  );

async function parentWithPreorder() {
  const userId = randomUUID();
  await db.insert(schema.profiles).values({
    id: userId,
    phone: `+9193${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    fullName: 'Asha Rao',
  });
  const preorderId = await createPreorder(db, userId, {
    booklistId: CLASS1,
    skuIds: KEYS.map(sku),
  });
  return { userId, preorderId };
}

beforeAll(async () => {
  for (const k of KEYS) await setStock(k, { 'store-blr-north': 5 });
});
afterAll(() => handle.close());

describe('pack ahead (D-170)', () => {
  it('packs a bag, holds its stock, and frees it when unpacked or cancelled', async () => {
    const staff = await actor('staff.gk-blr-n@penpencil.test');
    const p = await parentWithPreorder();
    const board = await packAheadBoard(staff, NORTH);
    const list = board.lists.find((l) => l.booklistId === CLASS1)!;
    const bag = list.bags.find((b) => b.preorderId === p.preorderId)!;
    expect(bag).toMatchObject({ parentName: 'Asha', ready: true, pack: null });
    expect(bag.phoneHint).toMatch(/^••\d{4}$/);
    expect(list.pick.find((l) => l.skuId === sku('book-english-1'))!.toPack).toBeGreaterThan(0);

    const before = await reserved('book-english-1');
    const pk = await packPreorder(staff, p.preorderId);
    expect(pk.packNo).toMatch(/^PK-[A-Z2-9]{6}$/);
    expect(await reserved('book-english-1')).toBe(before + 1);
    await expect(packPreorder(staff, p.preorderId)).rejects.toMatchObject({
      code: 'already_packed',
    });
    expect((await packedPreorders(db, [p.preorderId])).get(p.preorderId)?.packNo).toBe(pk.packNo);
    const after = (await packAheadBoard(staff, NORTH)).lists
      .find((l) => l.booklistId === CLASS1)!
      .bags.find((b) => b.preorderId === p.preorderId)!;
    expect(after.pack?.packNo).toBe(pk.packNo);

    await unpackPreorder(staff, p.preorderId);
    expect(await reserved('book-english-1')).toBe(before);
    await packPreorder(staff, p.preorderId);
    await cancelPreorder(db, p.userId, p.preorderId);
    expect(await reserved('book-english-1')).toBe(before);

    // Staff of another store cannot see or pack here.
    const south = await actor('staff.gk-blr-s@penpencil.test');
    await expect(packAheadBoard(south, NORTH)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('does not pack a bag that is short, and moves a packed bag into the cart', async () => {
    const staff = await actor('staff.gk-blr-n@penpencil.test');
    await setStock('book-hindi-1', {});
    const short = await parentWithPreorder();
    await expect(packPreorder(staff, short.preorderId)).rejects.toMatchObject({
      code: 'insufficient_stock',
    });
    expect((await packedPreorders(db, [short.preorderId])).size).toBe(0);
    await setStock('book-hindi-1', { 'store-blr-north': 5 });

    const p = await parentWithPreorder();
    await packPreorder(staff, p.preorderId);
    const before = await reserved('book-hindi-1');
    const r = await addBooklistToCart(
      db,
      { userId: p.userId },
      {
        booklistId: CLASS1,
        skuIds: KEYS.map(sku),
        pincode: '560094',
        prefer: 'delivery',
        preorderId: p.preorderId,
        userId: p.userId,
      },
    );
    expect(r.added).toBe(2);
    expect(await reserved('book-hindi-1')).toBe(before - 1);
    // Even when the family prefers delivery, a packed bag is picked up where it was packed.
    const lines = (await db.execute(sql`
      select ci.fulfilment, ci.pickup_location_id from cart_items ci
        join carts c on c.id = ci.cart_id where c.user_id = ${p.userId}`)) as unknown as {
      fulfilment: string;
      pickup_location_id: string;
    }[];
    expect(lines.every((l) => l.fulfilment === 'pickup' && l.pickup_location_id === NORTH)).toBe(
      true,
    );
    const [pack] = (await db.execute(sql`
      select status, release_reason from preorder_packs where preorder_id = ${p.preorderId}`)) as unknown as {
      status: string;
      release_reason: string;
    }[];
    expect(pack).toEqual({ status: 'released', release_reason: 'ordered' });
  });

  it('frees bags the family did not order within the hold', async () => {
    const staff = await actor('staff.gk-blr-n@penpencil.test');
    const p = await parentWithPreorder();
    await packPreorder(staff, p.preorderId);
    await db.execute(sql`
      update preorders set status = 'notified', notified_at = now() - interval '20 days'
       where id = ${p.preorderId}`);
    const before = await reserved('book-english-1');
    expect(await expirePacks(db)).toBeGreaterThanOrEqual(1);
    expect(await reserved('book-english-1')).toBe(before - 1);
  });
});
