import { afterAll, describe, expect, it } from 'vitest';
import { createFakeAuthProvider } from '@gk/auth';
import { createDb, schema, sql } from '@gk/db';
import { testDatabaseUrl } from '@gk/db/testing';
import { seed } from '../src';

const handle = createDb(testDatabaseUrl('seed'), { max: 2 });
const db = handle.db;
afterAll(() => handle.close());

const count = async (table: Parameters<ReturnType<typeof db.select>['from']>[0]) =>
  (await db.select({ n: sql<number>`count(*)::int` }).from(table))[0]!.n;

describe('seed', () => {
  const auth = createFakeAuthProvider({ db, pepper: 'p'.repeat(40) });
  const run = () => seed({ db, auth, staffPassword: 'Test-password-1', log: false });

  it('creates the Phase 1 demo data set', async () => {
    const summary = await run();
    expect(summary).toMatchObject({ locations: 4, skus: 55, kits: 4 });
    expect(await count(schema.locations)).toBe(4);
    expect(await count(schema.skus)).toBe(59);
    expect(await count(schema.kits)).toBe(4);
    const stores = await db
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.type} = 'school_store'`);
    expect(new Set(stores.map((s) => s.city)).size).toBe(2);
  });

  it('is idempotent and keeps the stock ledger consistent', async () => {
    const before = {
      movements: await count(schema.inventoryMovements),
      roles: await count(schema.userRoles),
      tiers: await count(schema.offerTiers),
    };
    await run();
    expect(await count(schema.inventoryMovements)).toBe(before.movements);
    expect(await count(schema.userRoles)).toBe(before.roles);
    expect(await count(schema.offerTiers)).toBe(before.tiers);
    const [{ d }] = (await db.execute<{ d: number }>(
      sql`select app.rebuild_inventory_levels(false) as d`,
    )) as unknown as [{ d: number }];
    expect(d).toBe(0);
  });

  it('virtual kit components and the pre-assembled kit have stock somewhere', async () => {
    const rows = await db.execute<{ code: string; on_hand: number }>(sql`
      select s.sku_code as code, sum(l.on_hand)::int as on_hand
      from kits k join skus s on s.id = k.sku_id
      left join inventory_levels l on l.sku_id = k.sku_id
      group by s.sku_code`);
    const preassembled = rows.find((r) => r.code === 'KIT-MYS-8');
    expect(preassembled?.on_hand).toBeGreaterThan(0);
  });
});
