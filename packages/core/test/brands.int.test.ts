import { afterAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import type { StorageProvider } from '@gk/storage';
import {
  brandBySlug,
  deleteBrand,
  getBrand,
  getProductDetail,
  listBrands,
  listProducts,
  saveBrand,
  storeBrandLogo,
  upsertProduct,
  upsertSku,
} from '../src';
import { actor, db, handle } from './helpers';

afterAll(() => handle.close());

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

const run = Date.now().toString(36);

describe('brands (D-177)', () => {
  it('admins add a brand with logo, maker and supplier details; products link to it', async () => {
    const admin = await actor('admin@gurukulam.test');
    const logo = await storeBrandLogo(admin, storage, PNG);
    expect(logo).toMatch(/^brands\/.+\.png$/);
    const { id } = await saveBrand(
      admin,
      {
        name: `Camlin Test ${run}`,
        slug: `camlin-test-${run}`,
        manufacturerName: 'Kokuyo Camlin Ltd',
        manufacturerAddress: 'Mumbai, Maharashtra',
        countryOfOrigin: 'India',
        website: 'https://example.com',
        supplier: {
          supplierName: 'City Stationers',
          phone: '+91 98450 00000',
          gstin: '29abcde1234f1z5',
          leadTimeDays: 4,
        },
      },
      logo,
    );
    const detail = await getBrand(admin, id);
    expect(detail).toMatchObject({ logoKey: logo, manufacturerName: 'Kokuyo Camlin Ltd' });
    expect(detail.supplier).toMatchObject({ gstin: '29ABCDE1234F1Z5', leadTimeDays: 4 });
    await expect(saveBrand(admin, { name: `camlin test ${run}`, slug: 'other' })).rejects.toThrow(
      /another brand/,
    );

    // A product chooses the brand; its brand text follows the brand's name.
    const [cat] = (await db.execute(
      sql`select id from categories where slug = 'stationery'`,
    )) as unknown as { id: string }[];
    const p = await upsertProduct(admin, {
      name: 'Camlin Test Crayons',
      slug: `camlin-test-crayons-${run}`,
      status: 'active',
      categoryId: cat!.id,
      hsnCode: '9609',
      gstRateBp: 1200,
      brandId: id,
    });
    expect(p).toMatchObject({ brandId: id, brand: `Camlin Test ${run}` });
    await upsertSku(admin, {
      productId: p.id,
      skuCode: `ct-cray-${run}`,
      title: 'Box of 12',
      mrpPaise: 9_000,
      pricePaise: 9_000,
    });
    const page = await getProductDetail(db, `camlin-test-crayons-${run}`);
    expect(page.brandInfo).toMatchObject({
      slug: `camlin-test-${run}`,
      manufacturerName: 'Kokuyo Camlin Ltd',
    });
    expect(page.brandInfo).not.toHaveProperty('supplier');
    const listed = await listProducts(db, { brand: `camlin-test-${run}` });
    expect(listed.items.map((i) => i.slug)).toEqual([`camlin-test-crayons-${run}`]);

    // Renaming the brand renames the products' brand text.
    await saveBrand(admin, {
      id,
      name: `Camlin Kids ${run}`,
      slug: `camlin-test-${run}`,
      supplier: undefined,
    });
    const [row] = (await db.execute(
      sql`select brand from products where id = ${p.id}`,
    )) as unknown as { brand: string }[];
    expect(row!.brand).toBe(`Camlin Kids ${run}`);

    // CSV-style writes (brand text, no id) find the brand by name, or add one.
    const q = await upsertProduct(admin, {
      name: 'Faber Test Pencils',
      slug: `faber-test-pencils-${run}`,
      categoryId: cat!.id,
      hsnCode: '9609',
      gstRateBp: 1200,
      brand: `Faber Test ${run}`,
    });
    const faber = (await listBrands(admin)).find((b) => b.name === `Faber Test ${run}`);
    expect(faber).toMatchObject({ slug: `faber-test-${run}`, products: 1 });
    expect(q.brandId).toBe(faber!.id);

    // Hidden brands disappear from the shop; deleting one unlinks its products.
    await saveBrand(admin, {
      id,
      name: `Camlin Kids ${run}`,
      slug: `camlin-test-${run}`,
      active: false,
    });
    expect(await brandBySlug(db, `camlin-test-${run}`)).toBeNull();
    expect((await getProductDetail(db, `camlin-test-crayons-${run}`)).brandInfo).toBeNull();
    await deleteBrand(admin, id);
    const [after] = (await db.execute(
      sql`select brand_id from products where id = ${p.id}`,
    )) as unknown as { brand_id: string | null }[];
    expect(after!.brand_id).toBeNull();

    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    await expect(listBrands(staff)).rejects.toThrow();
    await expect(storeBrandLogo(staff, storage, PNG)).rejects.toThrow();
  });
});
