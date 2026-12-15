import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import type { StorageProvider } from '@gk/storage';
import {
  type AdminContext,
  addProductImage,
  DomainError,
  getProductDetail,
  getServiceContext,
  invalidateServiceContexts,
  listProducts,
  materialiseRadius,
  quoteKit,
  removeProductImage,
  updateLocation,
  upsertCategory,
  upsertKit,
  upsertProduct,
  upsertServiceArea,
  upsertSku,
} from '../src';
import { actor, db, handle, loc, sku } from './helpers';

let superAdmin: AdminContext;
let catalogAdmin: AdminContext;
let storeManager: AdminContext;

beforeAll(async () => {
  superAdmin = await actor('admin@gurukulam.test');
  catalogAdmin = await actor('catalog@gurukulam.test');
  storeManager = await actor('manager.gk-blr-n@gurukulam.test');
});
afterAll(() => handle.close());

const auditCount = async (action: string, entityId: string) =>
  (
    (await db.execute(
      sql`select count(*)::int as n from audit_logs where action = ${action} and entity_id = ${entityId}`,
    )) as unknown as { n: number }[]
  )[0]!.n;

const catId = (key: string) =>
  db
    .select()
    .from(schema.categories)
    .where(sql`${schema.categories.slug} = ${key}`)
    .then((r) => r[0]!);

describe('permissions', () => {
  it('store staff cannot edit the catalogue; central admin cannot edit locations', async () => {
    const books = await catId('books');
    await expect(
      upsertCategory(storeManager, { name: 'X', slug: 'x-cat', parentId: books.id }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      updateLocation(catalogAdmin, loc('store-blr-north'), { packSlaHours: 12 }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('categories', () => {
  it('moving a category re-roots descendant paths and blocks cycles', async () => {
    const books = await catId('books');
    const parent = await upsertCategory(catalogAdmin, {
      name: 'Competitive Exams',
      slug: 'competitive',
      parentId: books.id,
    });
    const child = await upsertCategory(catalogAdmin, {
      name: 'Olympiad',
      slug: 'olympiad',
      parentId: parent.id,
    });
    expect(child.path).toBe('books/competitive/olympiad');

    const stationery = await catId('stationery');
    await upsertCategory(catalogAdmin, {
      id: parent.id,
      name: 'Competitive Exams',
      slug: 'competitive',
      parentId: stationery.id,
    });
    expect((await catId('olympiad')).path).toBe('stationery/competitive/olympiad');

    await expect(
      upsertCategory(catalogAdmin, {
        id: parent.id,
        name: 'Competitive Exams',
        slug: 'competitive',
        parentId: child.id,
      }),
    ).rejects.toMatchObject({
      code: 'invalid',
    });
    expect(await auditCount('category.update', parent.id)).toBe(1);
  });

  it('duplicate slug → conflict', async () => {
    await expect(
      upsertCategory(catalogAdmin, { name: 'Books again', slug: 'books' }),
    ).rejects.toMatchObject({ code: 'conflict', status: 409 });
  });
});

describe('products, SKUs and derived kit prices', () => {
  it('creates a product with SKUs, grades and schools, visible once active', async () => {
    const textbooks = await catId('textbooks');
    const p = await upsertProduct(catalogAdmin, {
      name: 'Sanskrit Reader – Class 6',
      slug: 'sanskrit-reader-6',
      status: 'active',
      categoryId: textbooks.id,
      hsnCode: '4901',
      gstRateBp: 0,
      grades: [6],
      schoolIds: [sid('school-blr-north')],
    });
    await upsertSku(catalogAdmin, {
      productId: p.id,
      skuCode: 'bk-skt-6',
      title: 'Paperback',
      mrpPaise: 18_000,
      pricePaise: 17_000,
    });
    const detail = await getProductDetail(db, 'sanskrit-reader-6');
    expect(detail.skus[0]).toMatchObject({ skuCode: 'BK-SKT-6', pricePaise: 17_000 });
    expect(detail.grades).toEqual([6]);
    const listed = await listProducts(db, { schoolSlug: 'gurukulam-bengaluru-north', grade: 6 });
    expect(listed.items.map((i) => i.slug)).toContain('sanskrit-reader-6');
  });

  it('rejects price above MRP and invalid GST', async () => {
    const [p] = await db
      .select()
      .from(schema.products)
      .where(sql`${schema.products.slug} = 'sanskrit-reader-6'`);
    await expect(
      upsertSku(catalogAdmin, {
        productId: p!.id,
        skuCode: 'BK-SKT-6B',
        title: 'x',
        mrpPaise: 100,
        pricePaise: 200,
      }),
    ).rejects.toThrow();
    await expect(
      upsertProduct(catalogAdmin, {
        id: p!.id,
        name: 'x',
        slug: 'sanskrit-reader-6',
        categoryId: p!.categoryId,
        hsnCode: '4901',
        gstRateBp: 700,
      }),
    ).rejects.toThrow();
  });

  it('component price change re-prices "components minus discount" kits, audited', async () => {
    const kitSku = sku('kit-blr-south-5');
    const [before] = await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${kitSku}`);
    const [geo] = await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${sku('geometry-box')}`);
    const kitAudits = await auditCount('sku.price_change', kitSku);
    const geoAudits = await auditCount('sku.price_change', geo!.id);
    await upsertSku(catalogAdmin, {
      ...geo!,
      hsnCode: geo!.hsnCode,
      gstRateBp: geo!.gstRateBp,
      pricePaise: geo!.pricePaise + 1000,
    });
    const [after] = await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${kitSku}`);
    expect(after!.pricePaise - before!.pricePaise).toBe(950); // +₹10 less 5%
    expect(await auditCount('sku.price_change', kitSku)).toBe(kitAudits + 1);
    expect(await auditCount('sku.price_change', geo!.id)).toBe(geoAudits + 1);
    // The quote agrees with the stored price.
    expect((await quoteKit(db, 'kit-blr-south-5', [])).pricePaise).toBe(after!.pricePaise);
  });
});

describe('kits', () => {
  it('creates a fixed-price kit; rejects kits inside kits', async () => {
    const kitsCat = await catId('kits');
    const k = await upsertKit(catalogAdmin, {
      name: 'Stationery Starter Kit',
      slug: 'stationery-starter',
      status: 'active',
      categoryId: kitsCat.id,
      skuCode: 'KIT-STARTER',
      hsnCode: '9609',
      gstRateBp: 1200,
      stockMode: 'virtual',
      pricingMode: 'fixed',
      fixedPricePaise: 20_000,
      components: [
        { skuId: sku('pencils-hb'), quantity: 2 },
        { skuId: sku('eraser'), quantity: 1, optional: true },
      ],
    });
    expect(k.pricePaise).toBe(20_000);
    expect(k.mrpPaise).toBeGreaterThanOrEqual(20_000);
    const quote = await quoteKit(db, 'stationery-starter', [sku('eraser')]);
    expect(quote.pricePaise).toBeLessThan(20_000);

    await expect(
      upsertKit(catalogAdmin, {
        name: 'Nested',
        slug: 'nested-kit',
        categoryId: kitsCat.id,
        skuCode: 'KIT-NESTED',
        hsnCode: '9609',
        gstRateBp: 1200,
        stockMode: 'virtual',
        pricingMode: 'fixed',
        fixedPricePaise: 1000,
        components: [{ skuId: k.skuId, quantity: 1 }],
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });
});

describe('locations and service areas', () => {
  const south = loc('store-blr-south');
  let saved: typeof schema.locations.$inferSelect;
  beforeAll(async () => {
    [saved] = (await db
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${south}`)) as [typeof saved];
  });
  afterAll(async () => {
    // Leave the shared test DB as seeded for the other suites.
    await db
      .delete(schema.locationServiceAreas)
      .where(
        sql`${schema.locationServiceAreas.locationId} = ${south} and (${schema.locationServiceAreas.source} = 'radius' or ${schema.locationServiceAreas.pincode} = '560094')`,
      );
    await db
      .update(schema.locations)
      .set({
        localDeliveryEnabled: saved.localDeliveryEnabled,
        localDeliveryRadiusKm: saved.localDeliveryRadiusKm,
      })
      .where(sql`${schema.locations.id} = ${south}`);
    invalidateServiceContexts();
  });

  it('radius materialises own-delivery pincodes; manual rows win; context sees it', async () => {
    await updateLocation(superAdmin, south, { localDeliveryEnabled: true });
    // 560094 (BLR North) is ~15+ km from BLR South: outside a 5 km radius, inside 30 km.
    const small = await materialiseRadius(superAdmin, {
      locationId: south,
      radiusKm: 5,
      etaMinDays: 1,
      etaMaxDays: 1,
    });
    // Within 5 km only 560078/560076, both already manual rows → nothing generated.
    expect(small.pincodes).toEqual([]);

    const big = await materialiseRadius(superAdmin, {
      locationId: south,
      radiusKm: 30,
      etaMinDays: 1,
      etaMaxDays: 2,
    });
    expect(big.pincodes).toContain('560094');
    expect(big.pincodes).not.toContain('560078'); // manual row kept
    const ctx = await getServiceContext(db, '560094', { fresh: true });
    expect(ctx.candidates.find((c) => c.code === 'GK-BLR-S')?.ownDelivery).toEqual({
      etaMinDays: 1,
      etaMaxDays: 2,
    });

    // A manual row for 560094 takes precedence over the radius on the next run.
    await upsertServiceArea(superAdmin, {
      locationId: south,
      mode: 'own_delivery',
      target: { kind: 'pincode', pincode: '560094' },
      etaMinDays: 2,
      etaMaxDays: 3,
    });
    const again = await materialiseRadius(superAdmin, {
      locationId: south,
      radiusKm: 30,
      etaMinDays: 1,
      etaMaxDays: 2,
    });
    expect(again.pincodes).not.toContain('560094');
    expect(
      (await getServiceContext(db, '560094', { fresh: true })).candidates.find(
        (c) => c.code === 'GK-BLR-S',
      )?.ownDelivery,
    ).toEqual({
      etaMinDays: 2,
      etaMaxDays: 3,
    });
  });

  it('pickup cannot be enabled on the central warehouse', async () => {
    await expect(
      updateLocation(superAdmin, loc('cwh-blr'), { pickupEnabled: true }),
    ).rejects.toBeInstanceOf(DomainError);
  });
});

describe('product images', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const objects = new Map<string, Uint8Array>();
  const storage: StorageProvider = {
    name: 'local',
    put: async (k, b) => void objects.set(k, b),
    delete: async (k) => void objects.delete(k),
    publicUrl: (k) => `/media/${k}`,
    putPrivate: async () => {},
    readPrivate: async () => null,
  };

  it('stores sniffed images, rejects others, cleans up on delete', async () => {
    const productId = sid('product:atlas');
    const img = await addProductImage(catalogAdmin, storage, {
      productId,
      bytes: PNG,
      alt: 'Atlas cover',
    });
    expect(img.storageKey).toMatch(/^products\/.+\.png$/);
    expect(objects.has(img.storageKey)).toBe(true);
    await expect(
      addProductImage(catalogAdmin, storage, {
        productId,
        bytes: new TextEncoder().encode('<svg/>'),
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
    await expect(
      addProductImage(storeManager, storage, { productId, bytes: PNG }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(objects.size).toBe(1);
    await removeProductImage(catalogAdmin, storage, img.id);
    expect(objects.size).toBe(0);
  });
});

import { sid } from '@gk/seed';
