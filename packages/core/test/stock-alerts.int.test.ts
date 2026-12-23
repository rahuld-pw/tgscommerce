import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import { cancelStockAlert, myStockAlerts, runStockAlerts, watchingSkus, watchStock } from '../src';
import { db, handle, setStock, sku } from './helpers';

const KEY = 'belt-m';
let before: Record<string, number> = {};

async function customer() {
  const id = randomUUID();
  await db.insert(schema.profiles).values({
    id,
    phone: `+9196${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    fullName: 'Alert Parent',
  });
  return id;
}

const notices = async (userId: string) =>
  (await db.execute(sql`
    select template_key, payload from notifications where user_id = ${userId}`)) as unknown as {
    template_key: string;
    payload: { title: string; path: string };
  }[];

beforeAll(async () => {
  const rows = (await db.execute(sql`
    select l.code, coalesce(v.on_hand, 0)::int as n from locations l
      left join inventory_levels v on v.location_id = l.id and v.sku_id = ${sku(KEY)}`)) as unknown as {
    code: string;
    n: number;
  }[];
  before = Object.fromEntries(rows.map((r) => [r.code, Number(r.n)]));
  await setStock(KEY, {});
});
afterAll(async () => {
  await setStock(KEY, {
    'cwh-blr': before['CWH-BLR'] ?? 0,
    'store-blr-north': before['GK-BLR-N'] ?? 0,
    'store-blr-south': before['GK-BLR-S'] ?? 0,
    'store-mys': before['GK-MYS'] ?? 0,
  });
  await handle.close();
});

describe('back-in-stock alerts (D-168)', () => {
  it('sends one message when the item is back for that pincode', async () => {
    const u = await customer();
    const a = await watchStock(db, u, { skuId: sku(KEY), pincode: '560094' });
    expect(a.created).toBe(true);
    // Asking again keeps the one alert.
    expect(await watchStock(db, u, { skuId: sku(KEY), pincode: '560094' })).toEqual({
      id: a.id,
      created: false,
    });
    expect(await watchingSkus(db, u, [sku(KEY), sku('belt-s')])).toEqual([sku(KEY)]);

    expect((await runStockAlerts(db, { skuIds: [sku(KEY)] })).notified).toBe(0);
    await setStock(KEY, { 'store-blr-north': 3 });
    const r = await runStockAlerts(db, { skuIds: [sku(KEY)] });
    expect(r.notified).toBeGreaterThanOrEqual(1);
    const n = await notices(u);
    expect(n.length).toBeGreaterThan(0);
    expect(n.every((x) => x.template_key === 'stock.back')).toBe(true);
    expect(n[0]!.payload.path).toBe('/p/uniform-belt?sku=BELT-M');
    expect(n[0]!.payload.title).toContain('Medium');
    const count = n.length;
    expect((await runStockAlerts(db, { skuIds: [sku(KEY)] })).notified).toBe(0);
    expect((await notices(u)).length).toBe(count);
    expect((await myStockAlerts(db, u))[0]).toMatchObject({ id: a.id, status: 'notified' });
    expect(await watchingSkus(db, u, [sku(KEY)])).toEqual([]);
  });

  it('waits while it is out of stock in that area, and can be stopped or expire', async () => {
    await setStock(KEY, {});
    const u = await customer();
    const a = await watchStock(db, u, { skuId: sku(KEY), pincode: '560094' });
    expect((await runStockAlerts(db, { skuIds: [sku(KEY)] })).notified).toBe(0);
    await cancelStockAlert(db, u, a.id);
    await expect(cancelStockAlert(db, u, a.id)).rejects.toMatchObject({ code: 'not_found' });
    const b = await watchStock(db, u, { skuId: sku(KEY), pincode: '560094' });
    expect(b.id).not.toBe(a.id);
    const r = await runStockAlerts(db, {
      skuIds: [sku(KEY)],
      now: new Date(Date.now() + 121 * 86_400_000),
    });
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect((await myStockAlerts(db, u)).map((x) => x.status).sort()).toEqual([
      'cancelled',
      'expired',
    ]);
    await expect(watchStock(db, u, { skuId: sku(KEY), pincode: '12345' })).rejects.toMatchObject({
      code: 'invalid',
    });
  });
});
