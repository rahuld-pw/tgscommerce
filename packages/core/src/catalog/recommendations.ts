import { type Executor, schema, sql } from '@gk/db';
import { productRelationInputSchema, type ProductRelationInput } from '@gk/validators';
import { type AdminContext, adminTx } from '../admin/tx';
import { invalid, notFound } from '../errors';
import { type ProductCard, listProducts } from './queries';

/**
 * Product page recommendations (D-109). Three rows, each without repeats from the rows above it:
 *
 * - crossSell "Frequently bought together": admin picks (kind cross_sell), then products bought in
 *   the same orders over the last year.
 * - related "Related products": admin picks (kind related), then products that share schools,
 *   classes, subject or board.
 * - similar "Similar products": the same category first, then sibling categories, nearest in price.
 *
 * Cards come from `listProducts({ids})`, so prices, offers and the pincode filter stay server-side.
 */
export interface ProductRecommendations {
  crossSell: ProductCard[];
  related: ProductCard[];
  similar: ProductCard[];
}

export const RELATION_MAX = 12;
const ROW = 8;

type IdRow = { id: string };

async function ids(db: Executor, q: ReturnType<typeof sql>): Promise<string[]> {
  return ((await db.execute(q)) as unknown as IdRow[]).map((r) => r.id);
}

export async function productRecommendations(
  db: Executor,
  productId: string,
  opts: { pincode?: string | null; now?: Date; limit?: number } = {},
): Promise<ProductRecommendations> {
  const limit = Math.min(12, Math.max(1, opts.limit ?? ROW));
  const want = limit * 3; // headroom for products the pincode filter drops
  const now = opts.now ?? new Date();
  const since = new Date(now.getTime() - 365 * 86_400_000).toISOString();

  const [curatedCross, bought, curatedRelated, alike, similarIds] = await Promise.all([
    ids(
      db,
      sql`select related_product_id::text as id from product_relations
        where product_id = ${productId} and kind = 'cross_sell' order by sort, created_at`,
    ),
    ids(
      db,
      sql`select s2.product_id::text as id
        from order_items a
        join skus s1 on s1.id = a.sku_id and s1.product_id = ${productId}
        join orders o on o.id = a.order_id
          and o.status not in ('cancelled', 'returned') and o.created_at >= ${since}::timestamptz
        join order_items b on b.order_id = a.order_id and b.sku_id <> a.sku_id
        join skus s2 on s2.id = b.sku_id and s2.product_id <> ${productId}
        group by s2.product_id
        order by count(distinct a.order_id) desc, s2.product_id
        limit ${want}`,
    ),
    ids(
      db,
      sql`select related_product_id::text as id from product_relations
        where product_id = ${productId} and kind = 'related' order by sort, created_at`,
    ),
    ids(
      db,
      sql`with me as (select id, subject, board from products where id = ${productId})
        select id from (
          select p.id::text as id, p.name,
            3 * (select count(*) from product_schools a
                  join product_schools b on b.school_id = a.school_id
                  where a.product_id = me.id and b.product_id = p.id)
            + (select count(*) from product_grades a join product_grades b on b.grade = a.grade
                  where a.product_id = me.id and b.product_id = p.id)
            + case when p.subject is not null and p.subject = me.subject then 2 else 0 end
            + case when p.board is not null and p.board = me.board then 1 else 0 end as score
          from products p, me
          where p.id <> me.id and p.status = 'active'
        ) x
        where score >= 2
        order by score desc, name
        limit ${want}`,
    ),
    ids(
      db,
      sql`with me as (
          select p.id, p.category_id, c.parent_id,
            (select min(price_paise) from skus where product_id = p.id and active) as price
          from products p join categories c on c.id = p.category_id where p.id = ${productId}
        )
        select p.id::text as id from products p
        join categories c on c.id = p.category_id, me
        where p.id <> me.id and p.status = 'active'
          and (p.category_id = me.category_id
            or (me.parent_id is not null and c.parent_id = me.parent_id))
        order by (p.category_id = me.category_id) desc,
          abs(coalesce((select min(price_paise) from skus where product_id = p.id and active), 0)
            - coalesce(me.price, 0)),
          p.name
        limit ${want}`,
    ),
  ]);

  const seen = new Set<string>([productId]);
  const pick = (...lists: string[][]) => {
    const out: string[] = [];
    for (const list of lists)
      for (const id of list) {
        if (seen.has(id) || out.includes(id)) continue;
        out.push(id);
      }
    return out;
  };
  const cards = async (list: string[]) => {
    if (!list.length) return [];
    const r = await listProducts(
      db,
      { ids: list, pageSize: Math.min(60, list.length) },
      { pincode: opts.pincode, now },
    );
    const items = r.items.slice(0, limit);
    for (const c of items) seen.add(c.id);
    return items;
  };

  const crossSell = await cards(pick(curatedCross, bought));
  const related = await cards(pick(curatedRelated, alike));
  const similar = await cards(pick(similarIds));
  return { crossSell, related, similar };
}

// ---------------------------------------------------------------- admin

export interface ProductRelationRow {
  kind: 'cross_sell' | 'related';
  productId: string;
  name: string;
  slug: string;
  type: 'standard' | 'kit';
  status: string;
  sort: number;
}

/** The product's hand-picked links, plus the active products an admin may pick from. */
export async function adminProductRelations(
  ctx: AdminContext,
  productId: string,
): Promise<{ links: ProductRelationRow[]; options: { value: string; label: string }[] }> {
  return adminTx(ctx, 'catalog.write', async (tx) => {
    const options = await tx
      .select({ value: schema.products.id, label: schema.products.name })
      .from(schema.products)
      .where(sql`${schema.products.status} = 'active' and ${schema.products.id} <> ${productId}`)
      .orderBy(schema.products.name);
    const rows = (await tx.execute(sql`
      select r.kind, p.id as product_id, p.name, p.slug, p.type, p.status, r.sort
      from product_relations r join products p on p.id = r.related_product_id
      where r.product_id = ${productId}
      order by r.kind, r.sort, r.created_at`)) as unknown as {
      kind: ProductRelationRow['kind'];
      product_id: string;
      name: string;
      slug: string;
      type: ProductRelationRow['type'];
      status: string;
      sort: number;
    }[];
    const links = rows.map((r) => ({
      kind: r.kind,
      productId: r.product_id,
      name: r.name,
      slug: r.slug,
      type: r.type,
      status: r.status,
      sort: r.sort,
    }));
    return { links, options };
  });
}

/**
 * Link `relatedProductId` to `productId` as a cross-sell or related pick (audited). With
 * `twoWay`, the reverse link is added too. At most RELATION_MAX picks per kind.
 */
export async function addProductRelation(ctx: AdminContext, raw: ProductRelationInput) {
  const input = productRelationInputSchema.parse(raw);
  if (input.productId === input.relatedProductId)
    throw invalid('a product cannot be linked to itself');
  return adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const found = await tx
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(sql`${schema.products.id} in (${input.productId}, ${input.relatedProductId})`);
    if (found.length !== 2) throw notFound('product');
    const pairs: [string, string][] = [[input.productId, input.relatedProductId]];
    if (input.twoWay) pairs.push([input.relatedProductId, input.productId]);
    for (const [from, to] of pairs) {
      const counted = (await tx.execute(sql`
        select count(*)::int as n from product_relations
        where product_id = ${from} and kind = ${input.kind}`)) as unknown as { n: number }[];
      const n = counted[0]?.n ?? 0;
      const inserted = await tx
        .insert(schema.productRelations)
        .values({ productId: from, relatedProductId: to, kind: input.kind, sort: n })
        .onConflictDoNothing()
        .returning();
      if (!inserted[0]) continue;
      if (n >= RELATION_MAX)
        throw invalid(`a product can have at most ${RELATION_MAX} picks of each kind`);
      await audit({
        action: 'product.relation_add',
        entityType: 'product',
        entityId: from,
        after: inserted[0],
      });
    }
  });
}

export async function removeProductRelation(
  ctx: AdminContext,
  input: { productId: string; relatedProductId: string; kind: 'cross_sell' | 'related' },
) {
  return adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const removed = await tx
      .delete(schema.productRelations)
      .where(
        sql`${schema.productRelations.productId} = ${input.productId}
          and ${schema.productRelations.relatedProductId} = ${input.relatedProductId}
          and ${schema.productRelations.kind} = ${input.kind}`,
      )
      .returning();
    if (!removed[0]) throw notFound('product link');
    await audit({
      action: 'product.relation_remove',
      entityType: 'product',
      entityId: input.productId,
      before: removed[0],
    });
  });
}
