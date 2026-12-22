import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  type AdminContext,
  deleteTerm,
  getKitDetail,
  getProductDetail,
  listProducts,
  quoteKit,
  receiveStock,
  resolveAvailability,
  saveTerm,
  termFacets,
  upsertKit,
  upsertProduct,
} from '../src';
import { actor, db, handle, loc } from './helpers';

let catalogAdmin: AdminContext;
let storeManager: AdminContext;
let warehouseManager: AdminContext;

beforeAll(async () => {
  catalogAdmin = await actor('catalog@gurukulam.test');
  storeManager = await actor('manager.gk-blr-n@gurukulam.test');
  warehouseManager = await actor('manager.cwh-blr@gurukulam.test');
});
afterAll(() => handle.close());

const run = Date.now().toString(36);
const catId = async (slug: string) =>
  (
    await db
      .select()
      .from(schema.categories)
      .where(sql`${schema.categories.slug} = ${slug}`)
  )[0]!.id;

describe('catalogue lists (D-123)', () => {
  it('admins keep the lists; products are tagged, filtered and show their tags', async () => {
    await expect(
      saveTerm(storeManager, { kind: 'board', name: 'X', slug: `x-${run}` }),
    ).rejects.toMatchObject({ code: 'forbidden' });

    const board = await saveTerm(catalogAdmin, {
      kind: 'board',
      name: `IB ${run}`,
      slug: `ib-${run}`,
    });
    const stream = await saveTerm(catalogAdmin, {
      kind: 'stream',
      name: `Vocational ${run}`,
      slug: `vocational-${run}`,
    });
    const section = await saveTerm(catalogAdmin, {
      kind: 'section',
      name: `E${run}`,
      slug: `e-${run}`,
    });
    // Same slug in another list is fine; the same slug twice in one list is not.
    await saveTerm(catalogAdmin, { kind: 'subject', name: 'IB', slug: `ib-${run}` });
    await expect(
      saveTerm(catalogAdmin, { kind: 'board', name: 'IB again', slug: `ib-${run}` }),
    ).rejects.toMatchObject({ status: 409 });

    const product = await upsertProduct(catalogAdmin, {
      name: `Design Technology ${run}`,
      slug: `design-tech-${run}`,
      status: 'active',
      categoryId: await catId('textbooks'),
      hsnCode: '4901',
      gstRateBp: 0,
      author: 'A. Writer',
      isbn: '978-81-7450-508-8',
      edition: '2nd edition',
      termIds: [board.id, stream.id, section.id],
    });
    await db.insert(schema.skus).values({
      productId: product.id,
      skuCode: `DT-${run}`.toUpperCase(),
      title: 'Paperback',
      mrpPaise: 30_000,
      pricePaise: 30_000,
    });

    const detail = await getProductDetail(db, product.slug);
    expect(detail).toMatchObject({
      author: 'A. Writer',
      isbn: '9788174505088',
      edition: '2nd edition',
      board: `IB ${run}`,
    });
    expect(detail.terms.map((x) => x.kind)).toEqual(['board', 'stream', 'section']);

    const hit = await listProducts(db, {
      terms: { board: `ib-${run}`, stream: `vocational-${run}` },
    });
    expect(hit.items.map((i) => i.slug)).toEqual([product.slug]);
    const miss = await listProducts(db, { terms: { board: `ib-${run}`, subject: 'mathematics' } });
    expect(miss.items).toEqual([]);
    // Authors and ISBNs are searchable.
    const byIsbn = await listProducts(db, { q: '9788174505088' });
    expect(byIsbn.items.map((i) => i.slug)).toContain(product.slug);

    const facets = await termFacets(db);
    expect(facets.find((f) => f.kind === 'board')?.terms).toContainEqual({
      name: `IB ${run}`,
      slug: `ib-${run}`,
      count: 1,
    });

    // Renaming a list entry renames the product's text; deleting it drops the tag.
    await saveTerm(catalogAdmin, {
      id: board.id,
      kind: 'board',
      name: `IB Diploma ${run}`,
      slug: `ib-${run}`,
    });
    expect((await getProductDetail(db, product.slug)).board).toBe(`IB Diploma ${run}`);
    await deleteTerm(catalogAdmin, board.id);
    const after = await getProductDetail(db, product.slug);
    expect(after.board).toBeNull();
    expect(after.terms.map((x) => x.kind)).toEqual(['stream', 'section']);
    const [audit] = (await db.execute(sql`select count(*)::int as n from audit_logs
      where entity_id = ${board.id} and action like 'term.%'`)) as unknown as { n: number }[];
    expect(audit!.n).toBe(3);
  });

  it('rejects a bad ISBN', async () => {
    await expect(
      upsertProduct(catalogAdmin, {
        name: 'Bad ISBN',
        slug: `bad-isbn-${run}`,
        categoryId: await catId('textbooks'),
        hsnCode: '4901',
        gstRateBp: 0,
        isbn: '12345',
      }),
    ).rejects.toThrow();
  });
});

describe('packed kits (D-124)', () => {
  it('have no components, keep their own stock and sell at a fixed price', async () => {
    const base = {
      name: `Art Kit ${run}`,
      slug: `art-kit-${run}`,
      status: 'active' as const,
      categoryId: await catId('kits'),
      skuCode: `ART-KIT-${run}`.toUpperCase(),
      hsnCode: '9609',
      gstRateBp: 1200,
      stockMode: 'packed' as const,
      pricingMode: 'fixed' as const,
      fixedPricePaise: 50_000,
      mrpPaise: 60_000,
      contents: ['12 sketch pens', 'A4 drawing book'],
    };
    // Packed kits need a fixed price and no components; other kits need components.
    await expect(
      upsertKit(catalogAdmin, {
        ...base,
        pricingMode: 'components_minus_discount',
        discount: { type: 'percent', value: 500 },
      }),
    ).rejects.toThrow();
    await expect(upsertKit(catalogAdmin, { ...base, stockMode: 'virtual' })).rejects.toThrow();

    const kit = await upsertKit(catalogAdmin, base);
    expect(kit).toMatchObject({ pricePaise: 50_000, mrpPaise: 60_000 });
    const detail = await getKitDetail(db, base.slug);
    expect(detail.kit).toMatchObject({
      stockMode: 'packed',
      components: [],
      contents: ['12 sketch pens', 'A4 drawing book'],
    });
    expect(await quoteKit(db, base.slug, [])).toMatchObject({ pricePaise: 50_000 });

    // Received like any item (a virtual kit is refused there).
    await receiveStock(warehouseManager, {
      locationId: loc('cwh-blr'),
      supplierName: 'Kit maker',
      invoiceNo: `K-${run}`,
      lines: [{ skuCode: base.skuCode, quantity: 5, unitCostPaise: 30_000 }],
    });
    const avail = await resolveAvailability(db, [{ skuId: kit.skuId }], '560094');
    expect(avail.items[0]!.serviceable).toBe(true);

    // It cannot become virtual while it still holds stock.
    await expect(
      upsertKit(catalogAdmin, {
        ...base,
        productId: kit.productId,
        stockMode: 'virtual',
        pricingMode: 'fixed',
        components: [{ skuId: kit.skuId, quantity: 1 }],
      }),
    ).rejects.toThrow(/stock of its own|kit cannot contain/);
  });
});
