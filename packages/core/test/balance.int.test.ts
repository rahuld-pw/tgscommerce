import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { acceptBalanceSuggestion, applyMoves, balanceSuggestions } from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';

const NORTH = loc('store-blr-north');
const SOUTH = loc('store-blr-south');

/** Record `n` units sold at a store through the ledger (as the fulfilment commit does). */
async function sell(key: string, location: string, n: number) {
  await db.transaction((tx) =>
    applyMoves(
      tx,
      [
        {
          skuId: sku(key),
          locationId: location,
          type: 'sale',
          onHand: -n,
          refType: 'adjustment',
          reason: 'test sale',
        },
      ],
      { actorType: 'system' },
    ),
  );
}

beforeAll(async () => {
  await setStock('watercolours', { 'store-blr-north': 30, 'store-blr-south': 40 });
  await sell('watercolours', NORTH, 28); // 1 a day at North; South sells none
});
afterAll(() => handle.close());

describe('stock balancing (D-175)', () => {
  it('suggests moving spare stock to the store that sells it, and accepting makes a transfer', async () => {
    const admin = await actor('admin@gurukulam.test');
    const all = await balanceSuggestions(admin);
    const s = all.find((x) => x.fromLocationId === SOUTH && x.toLocationId === NORTH);
    expect(s).toBeTruthy();
    const line = s!.lines.find((l) => l.skuId === sku('watercolours'))!;
    // North holds 2 and needs 21 days at 1/day → 19; South can spare 38.
    expect(line.quantity).toBe(19);
    expect(line.to).toMatchObject({ free: 2, soldPerWeek: 7, coverDays: 2 });
    expect(line.from.coverDays).toBeNull();

    // A North manager sees it too; North staff do not.
    const mgr = await actor('manager.gk-blr-n@gurukulam.test');
    const mine = await balanceSuggestions(mgr, { locationId: NORTH });
    expect(mine.some((x) => x.fromLocationId === SOUTH)).toBe(true);
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    await expect(balanceSuggestions(staff, { locationId: NORTH })).rejects.toThrow(/managers/);

    // Asking for more than suggested is refused.
    await expect(
      acceptBalanceSuggestion(admin, {
        fromLocationId: SOUTH,
        toLocationId: NORTH,
        lines: [{ skuId: sku('watercolours'), quantity: 50 }],
      }),
    ).rejects.toThrow(/at most 19/);

    const t = await acceptBalanceSuggestion(admin, {
      fromLocationId: SOUTH,
      toLocationId: NORTH,
      lines: [{ skuId: sku('watercolours'), quantity: 19 }],
    });
    expect(t.status).toBe('approved');
    const [tr] = await db
      .select()
      .from(schema.stockTransfers)
      .where(sql`${schema.stockTransfers.id} = ${t.id}`);
    expect(tr!.notes).toBe('Stock balancing');

    // Reserved at the source and on its way: the suggestion is gone.
    const after = await balanceSuggestions(admin);
    expect(
      after
        .flatMap((x) => x.lines.map((l) => ({ ...l, to: x.toLocationId })))
        .some((l) => l.skuId === sku('watercolours') && l.to === NORTH),
    ).toBe(false);
  });
});
