import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFakeAuthProvider } from '@gk/auth';
import { createDb, sql } from '@gk/db';
import { resetTestDatabase, testDatabaseUrl } from '@gk/db/testing';
import { seed } from '@gk/seed';
import {
  type Actor,
  type AdminContext,
  addToCart,
  pricingChanged,
  RESET_KEEPS,
  RESET_PHRASE,
  RESET_TABLES,
  resetClosure,
  resetPreview,
  resetShopData,
  viewCart,
} from '../src';

// Its own database: the reset empties everything the other suites rely on.
const url = testDatabaseUrl('reset');
let handle: ReturnType<typeof createDb>;
let db: ReturnType<typeof createDb>['db'];

async function ctxFor(email: string): Promise<AdminContext> {
  const [u] = (await db.execute(
    sql`select id from profiles where email = ${email}`,
  )) as unknown as { id: string }[];
  const roles = (await db.execute(
    sql`select role, location_id from user_roles where user_id = ${u!.id}`,
  )) as unknown as { role: Actor['roles'][number]['role']; location_id: string | null }[];
  return {
    db,
    actor: {
      userId: u!.id,
      roles: roles.map((r) => ({ role: r.role, locationId: r.location_id })),
    },
  };
}
const n = async (q: ReturnType<typeof sql>) =>
  ((await db.execute(q)) as unknown as { n: number }[])[0]!.n;

beforeAll(async () => {
  await resetTestDatabase(url);
  handle = createDb(url, { max: 2 });
  db = handle.db;
  await seed({
    db,
    auth: createFakeAuthProvider({ db, pepper: 'p'.repeat(40) }),
    staffPassword: 'Test-password-1',
    log: false,
  });
}, 180_000);
afterAll(async () => {
  await handle.close();
});

describe('start fresh (D-197)', () => {
  it('classifies every table as cleared or kept', async () => {
    const tables = (
      (await db.execute(
        sql`select tablename as t from pg_tables where schemaname = 'public'`,
      )) as unknown as { t: string }[]
    ).map((r) => r.t);
    const known = new Set<string>([
      ...Object.values(RESET_TABLES).flat(),
      ...RESET_KEEPS,
      'locations',
      'schools',
      '__drizzle_migrations',
    ]);
    expect(tables.filter((t) => !known.has(t))).toEqual([]);
  });

  it('pulls in the groups a choice depends on', () => {
    expect(resetClosure(['catalog'])).toEqual(['orders', 'stock', 'catalog']);
    expect(resetClosure(['customers', 'nope'])).toEqual(['orders', 'customers']);
  });

  it('is super admin only and needs the phrase', async () => {
    const central = await ctxFor('catalog@gurukulam.test');
    await expect(
      resetShopData(central, { groups: ['orders'], confirm: RESET_PHRASE }),
    ).rejects.toThrow();
    const sup = await ctxFor('admin@gurukulam.test');
    await expect(resetShopData(sup, { groups: ['orders'], confirm: 'yes' })).rejects.toThrow(
      /START FRESH/,
    );
  });

  it('a cart with no delivery fee rules shows the lines as not deliverable', async () => {
    const [r] =
      (await db.execute(sql`select s.id::text from skus s join products p on p.id = s.product_id
      where p.slug = 'book-physics-11' and s.active limit 1`)) as unknown as { id: string }[];
    const owner = { guestToken: 'reset-no-fees' };
    await addToCart(db, owner, { skuId: r!.id, quantity: 1, fulfilment: 'delivery' });
    await db.execute(sql`delete from shipping_fee_rules where mode <> 'pickup'`);
    pricingChanged();
    const view = await viewCart(db, owner, { pincode: '560094' });
    expect(view.lines[0]!.problem).toBe('not_deliverable');
    expect(view.ready).toBe(false);
  });

  it('empties everything but keeps staff, settings and templates', async () => {
    const sup = await ctxFor('admin@gurukulam.test');
    const staffBefore = await n(
      sql`select count(*)::int as n from user_roles where role in ('super_admin', 'central_admin')`,
    );
    const settingsBefore = await n(sql`select count(*)::int as n from settings`);
    const templatesBefore = await n(sql`select count(*)::int as n from notification_templates`);
    const preview = await resetPreview(sup);
    expect(preview.catalog).toBeGreaterThan(0);
    expect(preview.places).toBeGreaterThan(0);
    const r = await resetShopData(sup, {
      groups: ['places', 'customers'],
      confirm: 'start fresh',
    });
    expect(r.groups).toEqual(['orders', 'stock', 'catalog', 'places', 'customers']);
    for (const t of [
      'products',
      'skus',
      'inventory_levels',
      'locations',
      'schools',
      'kits',
      'booklists',
      'categories',
    ])
      expect(await n(sql`select count(*)::int as n from ${sql.identifier(t)}`), t).toBe(0);
    expect(
      await n(sql`select count(*)::int as n from profiles p where not exists (
        select 1 from user_roles r where r.user_id = p.id and r.role <> 'customer')`),
    ).toBe(0);
    expect(
      await n(
        sql`select count(*)::int as n from user_roles where role in ('super_admin', 'central_admin')`,
      ),
    ).toBe(staffBefore);
    expect(await n(sql`select count(*)::int as n from settings`)).toBe(settingsBefore);
    expect(await n(sql`select count(*)::int as n from notification_templates`)).toBe(
      templatesBefore,
    );
    expect(
      await n(sql`select count(*)::int as n from audit_logs where action = 'shop.reset'`),
    ).toBe(1);
    // The ledger rebuild check still agrees (nothing left to disagree about).
    expect(await n(sql`select app.rebuild_inventory_levels(false) as n`)).toBe(0);
  });
});
