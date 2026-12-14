import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, schema, sql, withAnonContext, withUserContext } from '../src';
import { expectDbError, makeFixture, testDb } from './fixtures';

const handle = testDb();
const db = handle.db;
let f: Awaited<ReturnType<typeof makeFixture>>;

beforeAll(async () => {
  f = await makeFixture(db);
});
afterAll(() => handle.close());

const asUser = <T>(userId: string, fn: Parameters<typeof withUserContext<T>>[2]) =>
  withUserContext(db, { userId }, fn);

describe('RLS: catalogue', () => {
  it('anon sees active products but not drafts', async () => {
    const ids = await withAnonContext(db, async (tx) =>
      (await tx.select({ id: schema.products.id }).from(schema.products)).map((r) => r.id),
    );
    expect(ids).toContain(f.active.id);
    expect(ids).not.toContain(f.draft.id);
  });

  it('anon cannot write', async () => {
    await expectDbError(
      withAnonContext(db, (tx) =>
        tx
          .update(schema.products)
          .set({ name: 'hacked' })
          .where(eq(schema.products.id, f.active.id)),
      ),
      /permission denied/,
    );
  });

  it('admin sees drafts', async () => {
    const ids = await asUser(f.admin, async (tx) =>
      (await tx.select({ id: schema.products.id }).from(schema.products)).map((r) => r.id),
    );
    expect(ids).toContain(f.draft.id);
  });
});

describe('RLS: own rows', () => {
  it('a customer sees only their own addresses', async () => {
    const rows = await asUser(f.customerA, (tx) => tx.select().from(schema.addresses));
    expect(rows.length).toBe(1);
    expect(rows[0]!.userId).toBe(f.customerA);
  });

  it('a customer cannot insert an address for someone else', async () => {
    await expectDbError(
      asUser(f.customerA, (tx) =>
        tx.insert(schema.addresses).values({
          userId: f.customerB,
          name: 'x',
          phone: 'x',
          line1: 'x',
          city: 'x',
          state: 'x',
          pincode: f.pincode,
        }),
      ),
      /row-level security/,
    );
  });

  it('a customer cannot read or grant roles', async () => {
    const roles = await asUser(f.customerA, (tx) => tx.select().from(schema.userRoles));
    expect(roles).toEqual([]);
    await expectDbError(
      asUser(f.customerA, (tx) =>
        tx.insert(schema.userRoles).values({ userId: f.customerA, role: 'super_admin' }),
      ),
      /row-level security/,
    );
  });

  it('central admin cannot grant super_admin', async () => {
    await expectDbError(
      asUser(f.admin, (tx) =>
        tx.insert(schema.userRoles).values({ userId: f.customerA, role: 'super_admin' }),
      ),
      /row-level security/,
    );
  });
});

describe('RLS: store scoping', () => {
  it('store staff see only their own store inventory', async () => {
    const rows = await asUser(f.staffA, (tx) =>
      tx.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.skuId, f.sku.id)),
    );
    expect(rows.map((r) => r.locationId)).toEqual([f.storeA.id]);
  });

  it('a manager of another store sees only that store', async () => {
    const rows = await asUser(f.managerB, (tx) =>
      tx.select().from(schema.inventoryLevels).where(eq(schema.inventoryLevels.skuId, f.sku.id)),
    );
    expect(rows.map((r) => r.locationId)).toEqual([f.storeB.id]);
  });

  it('staff cannot change stock directly (service path only)', async () => {
    const updated = await asUser(f.staffA, (tx) =>
      tx
        .update(schema.inventoryLevels)
        .set({ onHand: 999 })
        .where(eq(schema.inventoryLevels.locationId, f.storeA.id))
        .returning(),
    );
    expect(updated).toEqual([]);
  });

  it('customers see no inventory rows', async () => {
    const rows = await asUser(f.customerA, (tx) => tx.select().from(schema.inventoryLevels));
    expect(rows).toEqual([]);
  });
});

describe('integrity', () => {
  it('inventory ledger is append-only, even for the owner', async () => {
    const [m] = await db
      .insert(schema.inventoryMovements)
      .values({
        skuId: f.sku.id,
        locationId: f.storeA.id,
        type: 'adjustment',
        qtyOnHandDelta: 0,
        refType: 'test',
        actorType: 'system',
      })
      .returning();
    await expectDbError(
      db
        .update(schema.inventoryMovements)
        .set({ reason: 'x' })
        .where(eq(schema.inventoryMovements.id, m!.id)),
      /append-only/,
    );
    await expectDbError(
      db.delete(schema.inventoryMovements).where(eq(schema.inventoryMovements.id, m!.id)),
      /append-only/,
    );
  });

  it('reserved can never exceed on hand', async () => {
    await expectDbError(
      db
        .update(schema.inventoryLevels)
        .set({ reserved: 11 })
        .where(eq(schema.inventoryLevels.locationId, f.storeA.id)),
      /inventory_levels_reserved_le_on_hand/,
    );
  });

  it('offer tiers in a campaign cannot overlap', async () => {
    const [c] = await db
      .insert(schema.offerCampaigns)
      .values({ name: `c-${f.tag}` })
      .returning();
    await db.insert(schema.offerTiers).values({
      campaignId: c!.id,
      startsAt: new Date('2027-01-01T00:00:00+05:30'),
      endsAt: new Date('2027-02-01T00:00:00+05:30'),
      discountType: 'percent',
      value: 2000,
    });
    // Adjacent tier (half-open range) is fine...
    await db.insert(schema.offerTiers).values({
      campaignId: c!.id,
      startsAt: new Date('2027-02-01T00:00:00+05:30'),
      endsAt: new Date('2027-03-01T00:00:00+05:30'),
      discountType: 'percent',
      value: 1500,
    });
    // ...an overlapping one is not.
    await expectDbError(
      db.insert(schema.offerTiers).values({
        campaignId: c!.id,
        startsAt: new Date('2027-01-31T23:59:00+05:30'),
        endsAt: new Date('2027-02-10T00:00:00+05:30'),
        discountType: 'percent',
        value: 1000,
      }),
      /offer_tiers_no_overlap/,
    );
  });

  it('kit components cannot be kits', async () => {
    const [kitSku] = await db
      .insert(schema.skus)
      .values({
        productId: f.active.id,
        skuCode: `KIT-${f.tag}`,
        title: 'k',
        mrpPaise: 1,
        pricePaise: 1,
      })
      .returning();
    const [kitSku2] = await db
      .insert(schema.skus)
      .values({
        productId: f.active.id,
        skuCode: `KIT2-${f.tag}`,
        title: 'k',
        mrpPaise: 1,
        pricePaise: 1,
      })
      .returning();
    await db.insert(schema.kits).values([{ skuId: kitSku!.id }, { skuId: kitSku2!.id }]);
    await expectDbError(
      db
        .insert(schema.kitComponents)
        .values({ kitSkuId: kitSku!.id, componentSkuId: kitSku2!.id, quantity: 1 }),
      /itself a kit/,
    );
  });

  it('rebuild_inventory_levels detects and repairs drift from the ledger', async () => {
    // Bring the fixture rows in line with a ledger first.
    await db.execute(sql`select app.rebuild_inventory_levels(true)`);
    expect(
      (await db.execute<{ d: number }>(sql`select app.rebuild_inventory_levels(false) as d`))[0]!.d,
    ).toBe(0);
    await db
      .update(schema.inventoryLevels)
      .set({ onHand: 77 })
      .where(eq(schema.inventoryLevels.locationId, f.storeA.id));
    expect(
      (await db.execute<{ d: number }>(sql`select app.rebuild_inventory_levels(false) as d`))[0]!.d,
    ).toBe(1);
    await db.execute(sql`select app.rebuild_inventory_levels(true)`);
    expect(
      (await db.execute<{ d: number }>(sql`select app.rebuild_inventory_levels(false) as d`))[0]!.d,
    ).toBe(0);
  });
});
