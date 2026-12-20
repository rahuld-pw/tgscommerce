import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  addProductRelation,
  adminProductRelations,
  type AdminContext,
  DomainError,
  listProducts,
  productRecommendations,
  removeProductRelation,
} from '../src';
import { actor, db, handle } from './helpers';

let admin: AdminContext;
let manager: AdminContext;
/** Three active standard products, the first two in the same category. */
let a = '';
let b = '';
let c = '';
let multi = '';

beforeAll(async () => {
  admin = await actor('admin@gurukulam.test');
  manager = await actor('manager.gk-blr-n@gurukulam.test');
  const rows = (await db.execute(sql`
    select p.id::text, p.category_id::text as category from products p
    where p.status = 'active' and p.type = 'standard'
      and exists (select 1 from skus s where s.product_id = p.id and s.active)
    order by p.slug`)) as unknown as { id: string; category: string }[];
  const byCat = new Map<string, string[]>();
  for (const r of rows) byCat.set(r.category, [...(byCat.get(r.category) ?? []), r.id]);
  const pair = [...byCat.values()].find((l) => l.length >= 2)!;
  [a, b] = [pair[0]!, pair[1]!];
  c = rows.find((r) => r.id !== a && r.id !== b)!.id;
  const [m] = (await db.execute(sql`
    select p.id::text from products p where p.status = 'active' and p.type = 'standard'
      and (select count(*) from skus s where s.product_id = p.id and s.active) > 1
    limit 1`)) as unknown as { id: string }[];
  multi = m!.id;
  await db.execute(sql`delete from product_relations where product_id in (${a}, ${b})`);
});
afterAll(async () => {
  await db.execute(sql`delete from product_relations where product_id in (${a}, ${b}, ${c})`);
  await handle.close();
});

describe('quick add', () => {
  it('offers the SKU only for products without variants', async () => {
    const r = await listProducts(db, { ids: [a, multi] });
    const single = r.items.find((i) => i.id === a)!;
    const many = r.items.find((i) => i.id === multi)!;
    const [sku] = (await db.execute(
      sql`select id::text from skus where product_id = ${a} and active`,
    )) as unknown as { id: string }[];
    expect(single.quickAddSkuId).toBe(sku!.id);
    expect(many.quickAddSkuId).toBeNull();
  });
});

describe('product recommendations', () => {
  it('only catalogue admins may link products', async () => {
    await expect(
      addProductRelation(manager, { productId: a, relatedProductId: c, kind: 'related' }),
    ).rejects.toBeInstanceOf(DomainError);
    await expect(
      addProductRelation(admin, { productId: a, relatedProductId: a, kind: 'related' }),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('puts admin picks first, without repeats across rows', async () => {
    await addProductRelation(admin, {
      productId: a,
      relatedProductId: c,
      kind: 'cross_sell',
      twoWay: true,
    });
    await addProductRelation(admin, { productId: a, relatedProductId: b, kind: 'related' });
    // Adding the same link again is a no-op.
    await addProductRelation(admin, { productId: a, relatedProductId: b, kind: 'related' });

    const rec = await productRecommendations(db, a);
    expect(rec.crossSell[0]?.id).toBe(c);
    expect(rec.related[0]?.id).toBe(b);
    const all = [...rec.crossSell, ...rec.related, ...rec.similar].map((p) => p.id);
    expect(new Set(all).size).toBe(all.length);
    expect(all).not.toContain(a);

    // Two-way link: c suggests a back.
    expect((await productRecommendations(db, c)).crossSell[0]?.id).toBe(a);

    const { links, options } = await adminProductRelations(admin, a);
    expect(options.map((o) => o.value)).not.toContain(a);
    expect(links.map((l) => [l.kind, l.productId])).toEqual([
      ['cross_sell', c],
      ['related', b],
    ]);
    const audit = (await db.execute(sql`
      select count(*)::int as n from audit_logs
      where action = 'product.relation_add' and entity_id = ${a}`)) as unknown as { n: number }[];
    expect(audit[0]!.n).toBeGreaterThanOrEqual(2);
  });

  it('fills "similar" from the same category', async () => {
    await removeProductRelation(admin, { productId: a, relatedProductId: b, kind: 'related' });
    const rec = await productRecommendations(db, a);
    const shown = [...rec.crossSell, ...rec.related, ...rec.similar].map((p) => p.id);
    expect(shown).toContain(b);
    expect(rec.similar.length).toBeLessThanOrEqual(8);
  });
});
