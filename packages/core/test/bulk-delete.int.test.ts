import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  type AdminContext,
  bulkDeleteBooklists,
  bulkDeleteProducts,
  saveBooklist,
  upsertProduct,
  upsertSku,
} from '../src';
import { actor, db, handle, loc } from './helpers';

const SCHOOL_SLUG = 'gurukulam-bengaluru-north';
let superAdmin: AdminContext;
let central: AdminContext;
const stamp = Date.now().toString(36);

beforeAll(async () => {
  superAdmin = await actor('admin@gurukulam.test');
  central = await actor('catalog@gurukulam.test');
});
afterAll(async () => {
  await handle.close();
});

async function product(slug: string) {
  const [cat] = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(sql`${schema.categories.slug} = 'textbooks'`);
  const p = await upsertProduct(superAdmin, {
    name: `Bulk ${slug}`,
    slug: `bulk-${slug}-${stamp}`,
    status: 'active',
    categoryId: cat!.id,
    gstRateBp: 0,
  });
  await upsertSku(superAdmin, {
    productId: p.id,
    skuCode: `BULK-${slug}-${stamp}`.toUpperCase(),
    title: 'Paperback',
    mrpPaise: 10_000,
    pricePaise: 9_000,
  });
  return p.id;
}

describe('bulk delete (D-195)', () => {
  it('is for super admins only', async () => {
    const id = await product('perm');
    await expect(bulkDeleteProducts(central, 'standard', [id])).rejects.toThrow();
    await bulkDeleteProducts(superAdmin, 'standard', [id]);
  });

  it('deletes unused products and archives ones with stock history', async () => {
    const unused = await product('a');
    const stocked = await product('b');
    const [s] = await db
      .select({ id: schema.skus.id })
      .from(schema.skus)
      .where(sql`${schema.skus.productId} = ${stocked}`);
    // Any stock row refers to the SKU (zero stock keeps the ledger rebuildable).
    await db
      .insert(schema.inventoryLevels)
      .values({ skuId: s!.id, locationId: loc('store-blr-north'), onHand: 0, reserved: 0 });
    const r = await bulkDeleteProducts(superAdmin, 'standard', [unused, stocked]);
    expect(r).toEqual({ deleted: 1, archived: 1, closed: 0 });
    const left = await db
      .select({ id: schema.products.id, status: schema.products.status })
      .from(schema.products)
      .where(sql`${schema.products.id} in (${unused}, ${stocked})`);
    expect(left).toEqual([{ id: stocked, status: 'archived' }]);
  });

  it('ignores ids of the other kind', async () => {
    const id = await product('kind');
    const r = await bulkDeleteProducts(superAdmin, 'kit', [id]);
    expect(r.deleted + r.archived).toBe(0);
    await bulkDeleteProducts(superAdmin, 'standard', [id]);
  });

  it('deletes booklists and closes ones with live pre-orders', async () => {
    const [school] = await db
      .select({ id: schema.schools.id })
      .from(schema.schools)
      .where(sql`${schema.schools.slug} = ${SCHOOL_SLUG}`);
    const mk = (year: string) =>
      saveBooklist(superAdmin, {
        schoolId: school!.id,
        grade: 3,
        academicYear: year,
        title: `Bulk ${year}`,
        status: 'published',
        preorderOpen: true,
        earlyBirdBp: null,
        earlyBirdUntil: null,
      });
    const a = await mk('2097-98');
    const b = await mk('2098-99');
    const [user] = await db
      .select({ id: schema.profiles.id })
      .from(schema.profiles)
      .where(sql`${schema.profiles.phone} = '+919900000001'`);
    await db.insert(schema.preorders).values({ booklistId: b, userId: user!.id });
    const r = await bulkDeleteBooklists(superAdmin, [a, b]);
    expect(r).toEqual({ deleted: 1, archived: 0, closed: 1 });
    const left = await db
      .select({ id: schema.booklists.id, status: schema.booklists.status })
      .from(schema.booklists)
      .where(sql`${schema.booklists.id} in (${a}, ${b})`);
    expect(left).toEqual([{ id: b, status: 'closed' }]);
    await db.delete(schema.booklists).where(sql`${schema.booklists.id} = ${b}`);
  });
});
