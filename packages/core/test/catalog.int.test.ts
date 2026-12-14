import { afterAll, describe, expect, it } from 'vitest';
import {
  DomainError,
  getKitDetail,
  getProductDetail,
  getSchoolPage,
  listCategoryTree,
  listProducts,
  quoteKit,
  toPrefixTsQuery,
} from '../src';
import { db, handle, setStock, sku, WED_10AM } from './helpers';

afterAll(() => handle.close());
const opts = { now: WED_10AM };

describe('categories', () => {
  it('builds the tree', async () => {
    const tree = await listCategoryTree(db);
    const books = tree.find((c) => c.slug === 'books');
    expect(books?.children.map((c) => c.slug)).toEqual(['textbooks', 'reference']);
  });

  it('category listing includes descendants', async () => {
    const r = await listProducts(db, { categorySlug: 'books', pageSize: 60 });
    const slugs = r.items.map((i) => i.slug);
    expect(slugs).toContain('book-mathematics-1'); // textbooks
    expect(slugs).toContain('atlas'); // reference
    expect(slugs).not.toContain('tie');
    expect(r.locationFiltered).toBe(false);
  });
});

describe('search', () => {
  it('prefix query building is injection-safe', () => {
    expect(toPrefixTsQuery("geom box's & | !")).toBe('geom:* & box:* & s:*');
    expect(toPrefixTsQuery('  &&& ')).toBeNull();
  });

  it('finds by prefix and tolerates typos', async () => {
    expect((await listProducts(db, { q: 'geom' })).items.map((i) => i.slug)).toContain(
      'geometry-box',
    );
    const typo = await listProducts(db, { q: 'mathmatics', pageSize: 60 });
    expect(typo.items.some((i) => i.slug.startsWith('book-mathematics'))).toBe(true);
    expect((await listProducts(db, { q: 'zzqqxx' })).total).toBe(0);
  });
});

describe('location-aware listing', () => {
  it('hides products that cannot reach the pincode and adds badges', async () => {
    await setStock('tie', { 'store-blr-north': 2 });
    const blr = await listProducts(db, { q: 'tie' }, { pincode: '560094', ...opts });
    const tie = blr.items.find((i) => i.slug === 'uniform-tie');
    expect(tie?.badge).toMatchObject({ kind: 'pickup', when: 'today' });

    // BLR North stock can only reach Karnataka by courier → not in Chennai
    const chennai = await listProducts(db, { q: 'tie' }, { pincode: '600001', ...opts });
    expect(chennai.items.find((i) => i.slug === 'uniform-tie')).toBeUndefined();
    expect(chennai.locationFiltered).toBe(true);
  });

  it('pre-assembled Mysuru kit is not listed for Chennai but is for Mysuru (pickup filter)', async () => {
    const mys = await listProducts(
      db,
      { type: 'kit', mode: 'pickup' },
      { pincode: '570017', ...opts },
    );
    expect(mys.items.map((i) => i.slug)).toContain('kit-mys-8');
    const che = await listProducts(db, { type: 'kit' }, { pincode: '600001', ...opts });
    expect(che.items.map((i) => i.slug)).not.toContain('kit-mys-8');
  });

  it('price filter and sort', async () => {
    const r = await listProducts(db, {
      categorySlug: 'stationery',
      sort: 'price_asc',
      maxPricePaise: 10_000,
      pageSize: 60,
    });
    const prices = r.items.map((i) => i.pricePaise);
    expect(prices.every((p) => p <= 10_000)).toBe(true);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
  });

  it('total is stable when paging past the end', async () => {
    const first = await listProducts(db, { pageSize: 5 });
    const beyond = await listProducts(db, { pageSize: 5, page: 999 });
    expect(beyond.items).toEqual([]);
    expect(beyond.total).toBe(first.total);
  });
});

describe('product, kit and school pages', () => {
  it('product detail exposes option axes for the variant picker', async () => {
    const shirt = await getProductDetail(db, 'uniform-shirt');
    expect(shirt.skus.length).toBeGreaterThan(1);
    expect(Object.keys(shirt.optionAxes)).toContain('size');
    await expect(getProductDetail(db, 'nope')).rejects.toBeInstanceOf(DomainError);
  });

  it('kit detail and server-side quote with an optional component removed', async () => {
    const kit = await getKitDetail(db, 'kit-blr-south-5');
    expect(kit.kit.pricingMode).toBe('components_minus_discount');
    const full = await quoteKit(db, 'kit-blr-south-5', []);
    const noAtlas = await quoteKit(db, 'kit-blr-south-5', [sku('atlas')], {
      pincode: '560078',
      now: WED_10AM,
    });
    const atlas = kit.kit.components.find((c) => c.componentSkuId === sku('atlas'))!;
    expect(full.pricePaise - noAtlas.pricePaise).toBe(Math.round(atlas.unitPricePaise * 0.95));
    expect(noAtlas.availability?.items[0]?.skuId).toBe(sku('kit-blr-south-5'));
    await expect(quoteKit(db, 'kit-blr-south-5', [sku('geometry-box')])).rejects.toThrow();
  });

  it('school page for a grade', async () => {
    const page = await getSchoolPage(db, 'gurukulam-bengaluru-north', 1);
    expect(page.grades).toContain(1);
    expect(page.kits.map((k) => k.slug)).toEqual(['kit-blr-north-1']);
    expect(page.booklist.some((b) => b.slug === 'book-mathematics-1')).toBe(true);
    expect(page.booklist.every((b) => b.type === 'standard')).toBe(true);
  });
});
