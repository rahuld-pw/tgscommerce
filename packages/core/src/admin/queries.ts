import type { CatalogTerm } from '../catalog/terms';
import { getTableColumns, schema, sql, withUserContext } from '@gk/db';
import { assertCan } from '../authz';
import { notFound } from '../errors';
import type { AdminContext } from './tx';

/** Admin reads run under the actor's RLS context (drafts, archived and inactive rows included). */
function read<T>(ctx: AdminContext, fn: Parameters<typeof withUserContext<T>>[2]) {
  assertCan(ctx.actor, 'catalog.read');
  return withUserContext(ctx.db, { userId: ctx.actor.userId }, fn);
}

export async function adminCategories(ctx: AdminContext) {
  return read(ctx, (tx) =>
    tx
      .select({
        ...getTableColumns(schema.categories),
        // Products in this category and its sub-categories (archived ones left out).
        productCount: sql<number>`(
          select count(*)::int from products p join categories pc on pc.id = p.category_id
          where p.status <> 'archived'
            and (pc.path = "categories"."path" or pc.path like "categories"."path" || '/%')
        )`,
      })
      .from(schema.categories)
      .orderBy(schema.categories.path),
  );
}

export async function adminSchools(ctx: AdminContext) {
  return read(ctx, (tx) =>
    tx.select().from(schema.schools).orderBy(schema.schools.city, schema.schools.name),
  );
}

export interface AdminProductRow {
  id: string;
  slug: string;
  name: string;
  type: 'standard' | 'kit';
  status: 'draft' | 'active' | 'archived';
  category: string;
  sku_count: number;
  min_price: number | null;
  image_key: string | null;
  updated_at: string;
}

export async function adminProducts(
  ctx: AdminContext,
  opts: { q?: string; type?: 'standard' | 'kit'; page?: number; pageSize?: number } = {},
) {
  const pageSize = opts.pageSize ?? 50;
  const page = Math.max(1, opts.page ?? 1);
  const like = opts.q ? `%${opts.q.replace(/[%_\\]/g, '\\$&')}%` : null;
  return read(ctx, async (tx) => {
    const where = sql`true
      ${like ? sql`and (p.name ilike ${like} or p.slug ilike ${like} or exists (select 1 from skus s2 where s2.product_id = p.id and s2.sku_code ilike ${like}))` : sql``}
      ${opts.type ? sql`and p.type = ${opts.type}` : sql``}`;
    const rows = (await tx.execute(sql`
      select p.id, p.slug, p.name, p.type, p.status, c.name as category,
        (select count(*)::int from skus s where s.product_id = p.id) as sku_count,
        (select min(price_paise)::int from skus s where s.product_id = p.id) as min_price,
        (select storage_key from product_images i where i.product_id = p.id order by i.sort limit 1) as image_key,
        p.updated_at
      from products p join categories c on c.id = p.category_id
      where ${where} order by p.updated_at desc, p.name limit ${pageSize} offset ${(page - 1) * pageSize}`)) as unknown as AdminProductRow[];
    const [{ total } = { total: 0 }] = (await tx.execute(
      sql`select count(*)::int as total from products p where ${where}`,
    )) as unknown as { total: number }[];
    return { rows, total, page, pageSize };
  });
}

export async function adminProduct(ctx: AdminContext, id: string) {
  return read(ctx, async (tx) => {
    const [product] = await tx
      .select()
      .from(schema.products)
      .where(sql`${schema.products.id} = ${id}`);
    if (!product) throw notFound('product');
    const [skus, grades, schools, images, terms] = await Promise.all([
      tx
        .select()
        .from(schema.skus)
        .where(sql`${schema.skus.productId} = ${id}`)
        .orderBy(schema.skus.sort, schema.skus.skuCode),
      tx
        .select({ grade: schema.productGrades.grade })
        .from(schema.productGrades)
        .where(sql`${schema.productGrades.productId} = ${id}`),
      tx
        .select({ schoolId: schema.productSchools.schoolId })
        .from(schema.productSchools)
        .where(sql`${schema.productSchools.productId} = ${id}`),
      tx
        .select()
        .from(schema.productImages)
        .where(sql`${schema.productImages.productId} = ${id}`)
        .orderBy(schema.productImages.sort),
      tx
        .select({ termId: schema.productTerms.termId })
        .from(schema.productTerms)
        .where(sql`${schema.productTerms.productId} = ${id}`),
    ]);
    return {
      product,
      skus,
      grades: grades.map((g) => g.grade).sort((a, b) => a - b),
      schoolIds: schools.map((s) => s.schoolId),
      termIds: terms.map((x) => x.termId),
      images,
    };
  });
}

export async function adminKit(ctx: AdminContext, productId: string) {
  const base = await adminProduct(ctx, productId);
  const sku = base.skus[0];
  if (base.product.type !== 'kit' || !sku) throw notFound('kit');
  return read(ctx, async (tx) => {
    const [kit] = await tx
      .select()
      .from(schema.kits)
      .where(sql`${schema.kits.skuId} = ${sku.id}`);
    const components = (await tx.execute(sql`
      select kc.component_sku_id, s.sku_code, p.name as product_name, s.title, kc.quantity, kc.optional, s.price_paise
      from kit_components kc join skus s on s.id = kc.component_sku_id join products p on p.id = s.product_id
      where kc.kit_sku_id = ${sku.id} order by kc.sort`)) as unknown as {
      component_sku_id: string;
      sku_code: string;
      product_name: string;
      title: string;
      quantity: number;
      optional: boolean;
      price_paise: number;
    }[];
    return { ...base, sku, kit: kit!, components };
  });
}

export async function adminLocations(ctx: AdminContext) {
  return read(ctx, (tx) =>
    tx.select().from(schema.locations).orderBy(schema.locations.type, schema.locations.code),
  );
}

export async function adminLocation(ctx: AdminContext, id: string) {
  return read(ctx, async (tx) => {
    const [location] = await tx
      .select()
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${id}`);
    if (!location) throw notFound('location');
    const areas = await tx
      .select()
      .from(schema.locationServiceAreas)
      .where(sql`${schema.locationServiceAreas.locationId} = ${id}`)
      .orderBy(
        schema.locationServiceAreas.mode,
        schema.locationServiceAreas.source,
        schema.locationServiceAreas.pincode,
        schema.locationServiceAreas.city,
      );
    return { location, areas };
  });
}

/** Resolve SKU codes (kit component entry by code). */
export async function adminSkuIdsByCode(ctx: AdminContext, codes: string[]) {
  if (!codes.length) return new Map<string, string>();
  return read(ctx, async (tx) => {
    const rows = await tx
      .select({ id: schema.skus.id, code: schema.skus.skuCode })
      .from(schema.skus)
      .where(
        sql`${schema.skus.skuCode} in (${sql.join(
          codes.map((c) => sql`${c}`),
          sql`, `,
        )})`,
      );
    return new Map(rows.map((r) => [r.code, r.id]));
  });
}

/** Every catalogue list entry (inactive too), with how many products carry it (D-123). */
export async function adminTerms(ctx: AdminContext) {
  return read(ctx, async (tx) => {
    const rows = (await tx.execute(sql`
      select t.id, t.kind, t.name, t.slug, t.sort, t.active,
        (select count(*) from product_terms pt where pt.term_id = t.id)::int as products
      from catalog_terms t
      order by t.kind, t.sort, t.name`)) as unknown as (CatalogTerm & { products: number })[];
    return rows;
  });
}
