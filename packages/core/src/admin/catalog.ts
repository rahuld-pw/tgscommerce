import { schema, sql, type Tx } from '@gk/db';
import type { z } from 'zod';
import { KitConfigError, priceKit } from '@gk/pricing';
import {
  type CategoryInput,
  categoryInputSchema,
  type KitInput,
  kitInputSchema,
  type ProductInput,
  productInputSchema,
  type SchoolInput,
  schoolInputSchema,
  type SkuInput,
  skuInputSchema,
} from '@gk/validators';
import { invalidateCatalogMeta, invalidateServiceable, invalidateStock } from '../availability';
import { invalid, notFound } from '../errors';
import { uuidArray } from '../sql';
import { pricingChanged } from '../pricing/load';
import { replaceProductTerms, syncTextTerms } from '../catalog/terms';
import { resolveProductBrand } from '../catalog/brands';
import { type AdminContext, adminTx, type Audit } from './tx';

/** Catalogue edits change what listings show and what kits contain: drop the in-process caches. */
function invalidateCatalog(skuIds?: string[]) {
  invalidateCatalogMeta();
  invalidateStock(skuIds);
  invalidateServiceable();
}

// ---------------------------------------------------------------- categories

export async function upsertCategory(ctx: AdminContext, raw: CategoryInput) {
  const input = categoryInputSchema.parse(raw);
  const result = await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    let parentPath: string | null = null;
    if (input.parentId) {
      const [parent] = await tx
        .select()
        .from(schema.categories)
        .where(sql`${schema.categories.id} = ${input.parentId}`);
      if (!parent) throw notFound('parent category');
      parentPath = parent.path;
    }
    const path = parentPath ? `${parentPath}/${input.slug}` : input.slug;
    const values = {
      parentId: input.parentId ?? null,
      name: input.name,
      slug: input.slug,
      path,
      sort: input.sort,
      returnWindowDays: input.returnWindowDays,
      returnPolicy: input.returnPolicy,
      active: input.active,
    };

    if (!input.id) {
      const [row] = await tx.insert(schema.categories).values(values).returning();
      await audit({
        action: 'category.create',
        entityType: 'category',
        entityId: row!.id,
        after: row,
      });
      return row!;
    }

    const [before] = await tx
      .select()
      .from(schema.categories)
      .where(sql`${schema.categories.id} = ${input.id}`)
      .for('update');
    if (!before) throw notFound('category');
    if (
      input.parentId === input.id ||
      (parentPath && (parentPath === before.path || parentPath.startsWith(`${before.path}/`)))
    ) {
      throw invalid('a category cannot be moved under itself');
    }
    const [row] = await tx
      .update(schema.categories)
      .set({ ...values, updatedAt: new Date() })
      .where(sql`${schema.categories.id} = ${input.id}`)
      .returning();
    if (before.path !== path) {
      // Re-root every descendant's materialised path.
      await tx.execute(sql`update categories set path = ${path} || substr(path, ${before.path.length + 1}), updated_at = now()
        where path like ${`${before.path}/%`}`);
    }
    await audit({
      action: 'category.update',
      entityType: 'category',
      entityId: input.id,
      before,
      after: row,
    });
    return row!;
  });
  invalidateCatalog();
  return result;
}

// ---------------------------------------------------------------- products

async function replaceProductLinks(
  tx: Tx,
  productId: string,
  grades: number[],
  schoolIds: string[],
) {
  await tx
    .delete(schema.productGrades)
    .where(sql`${schema.productGrades.productId} = ${productId}`);
  await tx
    .delete(schema.productSchools)
    .where(sql`${schema.productSchools.productId} = ${productId}`);
  const uniqueGrades = [...new Set(grades)];
  const uniqueSchools = [...new Set(schoolIds)];
  if (uniqueGrades.length)
    await tx
      .insert(schema.productGrades)
      .values(uniqueGrades.map((grade) => ({ productId, grade })));
  if (uniqueSchools.length)
    await tx
      .insert(schema.productSchools)
      .values(uniqueSchools.map((schoolId) => ({ productId, schoolId })));
}

/** Create or update a standard product with its grade and school tags. Kits go through upsertKit. */
/** Write step of upsertProduct, for callers that already hold an admin transaction (CSV import). */
export async function writeProduct(
  tx: Tx,
  audit: Audit,
  input: z.output<typeof productInputSchema>,
) {
  const { id, grades, schoolIds, termIds, brandId, brand, ...rest } = input;
  const fields = { ...rest, ...(await resolveProductBrand(tx, audit, brandId, brand)) };
  // Tags first from the form; from CSV, the board / subject / language text picks the tags.
  const tag = (tx: Tx, productId: string) =>
    termIds !== undefined
      ? replaceProductTerms(tx, productId, termIds)
      : syncTextTerms(tx, audit, productId, fields);
  if (!id) {
    const [row] = await tx
      .insert(schema.products)
      .values({ ...fields, type: 'standard' })
      .returning();
    await replaceProductLinks(tx, row!.id, grades, schoolIds);
    await tag(tx, row!.id);
    await audit({
      action: 'product.create',
      entityType: 'product',
      entityId: row!.id,
      after: { ...row, grades, schoolIds, termIds },
    });
    return row!;
  }
  const [before] = await tx
    .select()
    .from(schema.products)
    .where(sql`${schema.products.id} = ${id}`)
    .for('update');
  if (!before) throw notFound('product');
  if (before.type !== 'standard') throw invalid('kits are edited with the kit form');
  const [row] = await tx
    .update(schema.products)
    .set({ ...fields, updatedAt: new Date() })
    .where(sql`${schema.products.id} = ${id}`)
    .returning();
  await replaceProductLinks(tx, id, grades, schoolIds);
  await tag(tx, id);
  await audit({
    action: 'product.update',
    entityType: 'product',
    entityId: id,
    before,
    after: { ...row, grades, schoolIds, termIds },
  });
  return row!;
}

export async function upsertProduct(ctx: AdminContext, raw: ProductInput) {
  const input = productInputSchema.parse(raw);
  const result = await adminTx(ctx, 'catalog.write', (tx, audit) => writeProduct(tx, audit, input));
  invalidateCatalog();
  return result;
}

/** Archive (soft-delete) a product: it disappears from the storefront but stays on past orders. */
export async function archiveProduct(ctx: AdminContext, productId: string) {
  await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [row] = await tx
      .update(schema.products)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(sql`${schema.products.id} = ${productId}`)
      .returning({ id: schema.products.id });
    if (!row) throw notFound('product');
    await audit({
      action: 'product.archive',
      entityType: 'product',
      entityId: productId,
      after: { status: 'archived' },
    });
  });
  invalidateCatalog();
}

// ---------------------------------------------------------------- SKUs

/** Write step of upsertSku, for callers that already hold an admin transaction (CSV import). */
export async function writeSku(tx: Tx, audit: Audit, input: z.output<typeof skuInputSchema>) {
  const { id, ...fields } = input;
  const [product] = await tx
    .select()
    .from(schema.products)
    .where(sql`${schema.products.id} = ${fields.productId}`);
  if (!product) throw notFound('product');
  if (product.type === 'kit') throw invalid('kit SKUs are edited with the kit form');
  if (!id) {
    const [row] = await tx.insert(schema.skus).values(fields).returning();
    await audit({ action: 'sku.create', entityType: 'sku', entityId: row!.id, after: row });
    return row!;
  }
  const [before] = await tx
    .select()
    .from(schema.skus)
    .where(sql`${schema.skus.id} = ${id}`)
    .for('update');
  if (!before) throw notFound('sku');
  if (before.productId !== fields.productId) throw invalid('a SKU cannot move to another product');
  const [row] = await tx
    .update(schema.skus)
    .set({ ...fields, updatedAt: new Date() })
    .where(sql`${schema.skus.id} = ${id}`)
    .returning();
  const priceChanged = before.pricePaise !== row!.pricePaise || before.mrpPaise !== row!.mrpPaise;
  await audit({
    action: priceChanged ? 'sku.price_change' : 'sku.update',
    entityType: 'sku',
    entityId: id,
    before,
    after: row,
  });
  if (priceChanged || before.active !== row!.active) await refreshDerivedKitPrices(tx, audit, [id]);
  return row!;
}

export async function upsertSku(ctx: AdminContext, raw: SkuInput) {
  const input = skuInputSchema.parse(raw);
  const result = await adminTx(ctx, 'catalog.write', (tx, audit) => writeSku(tx, audit, input));
  invalidateCatalog([result.id]);
  return result;
}

export async function setSkuActive(ctx: AdminContext, skuId: string, active: boolean) {
  await adminTx(ctx, 'catalog.write', async (tx, audit) => {
    const [row] = await tx
      .update(schema.skus)
      .set({ active, updatedAt: new Date() })
      .where(sql`${schema.skus.id} = ${skuId}`)
      .returning({ id: schema.skus.id });
    if (!row) throw notFound('sku');
    await audit({
      action: active ? 'sku.activate' : 'sku.deactivate',
      entityType: 'sku',
      entityId: skuId,
      after: { active },
    });
  });
  invalidateCatalog();
}

// ---------------------------------------------------------------- kits

type ComponentRow = {
  componentSkuId: string;
  quantity: number;
  optional: boolean;
  unitPricePaise: number;
  unitMrpPaise: number;
};

async function loadComponentPrices(tx: Tx, kitSkuId: string): Promise<ComponentRow[]> {
  return tx
    .select({
      componentSkuId: schema.kitComponents.componentSkuId,
      quantity: schema.kitComponents.quantity,
      optional: schema.kitComponents.optional,
      unitPricePaise: schema.skus.pricePaise,
      unitMrpPaise: schema.skus.mrpPaise,
    })
    .from(schema.kitComponents)
    .innerJoin(schema.skus, sql`${schema.skus.id} = ${schema.kitComponents.componentSkuId}`)
    .where(sql`${schema.kitComponents.kitSkuId} = ${kitSkuId}`);
}

/** Price/MRP stored on the kit SKU = the full kit (nothing deselected). */
function fullKitPrice(
  kit: {
    pricingMode: 'fixed' | 'components_minus_discount';
    fixedPricePaise?: number | null;
    discount?: { type: 'percent' | 'flat'; value: number } | null;
    mrpOverride?: number | null;
  },
  components: ComponentRow[],
) {
  try {
    const p = priceKit({
      pricingMode: kit.pricingMode,
      fixedPricePaise: kit.fixedPricePaise ?? undefined,
      discount: kit.discount,
      components,
    });
    const mrp = Math.max(kit.mrpOverride ?? p.mrpPaise, p.pricePaise);
    return { pricePaise: p.pricePaise, mrpPaise: mrp };
  } catch (e) {
    if (e instanceof KitConfigError)
      throw invalid(`kit configuration: ${e.code}`, { componentSkuId: e.componentSkuId });
    throw e;
  }
}

/**
 * "Components minus discount" kits store a derived price. When a component's price changes,
 * recompute every such kit that contains it (audited as a price change).
 */
export async function refreshDerivedKitPrices(tx: Tx, audit: Audit, componentSkuIds: string[]) {
  if (!componentSkuIds.length) return;
  const kits = (await tx.execute(sql`
    select k.sku_id, k.kit_discount_type, k.kit_discount_value, s.price_paise, s.mrp_paise
    from kits k join skus s on s.id = k.sku_id
    where k.pricing_mode = 'components_minus_discount'
      and exists (select 1 from kit_components kc where kc.kit_sku_id = k.sku_id and kc.component_sku_id = any(${uuidArray(componentSkuIds)}))
    order by k.sku_id
    for update of s`)) as unknown as {
    sku_id: string;
    kit_discount_type: 'percent' | 'flat';
    kit_discount_value: number;
    price_paise: number;
    mrp_paise: number;
  }[];
  for (const k of kits) {
    const components = await loadComponentPrices(tx, k.sku_id);
    const next = fullKitPrice(
      {
        pricingMode: 'components_minus_discount',
        discount: { type: k.kit_discount_type, value: k.kit_discount_value },
      },
      components,
    );
    if (next.pricePaise === k.price_paise && next.mrpPaise === k.mrp_paise) continue;
    await tx
      .update(schema.skus)
      .set({ ...next, updatedAt: new Date() })
      .where(sql`${schema.skus.id} = ${k.sku_id}`);
    await audit({
      action: 'sku.price_change',
      entityType: 'sku',
      entityId: k.sku_id,
      before: { pricePaise: k.price_paise, mrpPaise: k.mrp_paise },
      after: { ...next, reason: 'component_price_change' },
    });
  }
}

/** Create or update a kit: product (type kit) + its single SKU + kits row + components. */
/** Write step of upsertKit, for callers that already hold an admin transaction (CSV import). */
export async function writeKit(tx: Tx, audit: Audit, input: z.output<typeof kitInputSchema>) {
  const componentIds = input.components.map((c) => c.skuId);
  const compRows = (await tx.execute(sql`
      select s.id, s.active, p.type from skus s join products p on p.id = s.product_id
      where s.id = any(${uuidArray(componentIds)})`)) as unknown as {
    id: string;
    active: boolean;
    type: 'standard' | 'kit';
  }[];
  const byId = new Map(compRows.map((r) => [r.id, r]));
  for (const id of componentIds) {
    const r = byId.get(id);
    if (!r) throw invalid('unknown component SKU', { skuId: id });
    if (r.type !== 'standard') throw invalid('a kit cannot contain another kit', { skuId: id });
  }

  const productFields = {
    name: input.name,
    slug: input.slug,
    status: input.status,
    description: input.description,
    categoryId: input.categoryId,
    hsnCode: input.hsnCode,
    gstRateBp: input.gstRateBp,
  };

  let productId = input.productId;
  let skuId: string;
  let before: unknown = null;
  if (!productId) {
    const [p] = await tx
      .insert(schema.products)
      .values({ ...productFields, type: 'kit' })
      .returning();
    productId = p!.id;
    const [s] = await tx
      .insert(schema.skus)
      .values({ productId, skuCode: input.skuCode, title: 'Kit', mrpPaise: 0, pricePaise: 0 })
      .returning();
    skuId = s!.id;
  } else {
    const [p] = await tx
      .select()
      .from(schema.products)
      .where(sql`${schema.products.id} = ${productId}`)
      .for('update');
    if (!p) throw notFound('kit');
    if (p.type !== 'kit') throw invalid('not a kit');
    const [s] = await tx
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.productId} = ${productId}`)
      .for('update');
    if (!s) throw notFound('kit sku');
    skuId = s.id;
    const [k] = await tx
      .select()
      .from(schema.kits)
      .where(sql`${schema.kits.skuId} = ${skuId}`);
    const comps = await tx
      .select()
      .from(schema.kitComponents)
      .where(sql`${schema.kitComponents.kitSkuId} = ${skuId}`);
    before = { product: p, sku: s, kit: k, components: comps };
    if (k && k.stockMode !== 'virtual' && input.stockMode === 'virtual') {
      const [held] = (await tx.execute(sql`
        select coalesce(sum(on_hand + reserved), 0)::int as n from inventory_levels
        where sku_id = ${skuId}`)) as unknown as { n: number }[];
      if ((held?.n ?? 0) > 0)
        throw invalid('this kit still has stock of its own: sell, break up or adjust it first');
    }
    await tx
      .update(schema.products)
      .set({ ...productFields, updatedAt: new Date() })
      .where(sql`${schema.products.id} = ${productId}`);
    await tx
      .update(schema.skus)
      .set({ skuCode: input.skuCode, updatedAt: new Date() })
      .where(sql`${schema.skus.id} = ${skuId}`);
  }

  const kitValues = {
    stockMode: input.stockMode,
    pricingMode: input.pricingMode,
    kitDiscountType:
      input.pricingMode === 'components_minus_discount' ? input.discount!.type : null,
    kitDiscountValue:
      input.pricingMode === 'components_minus_discount' ? input.discount!.value : null,
    schoolId: input.schoolId ?? null,
    grade: input.grade ?? null,
    academicYear: input.academicYear ?? null,
    contents: input.stockMode === 'packed' ? input.contents : [],
  };
  await tx
    .insert(schema.kits)
    .values({ skuId, ...kitValues })
    .onConflictDoUpdate({
      target: schema.kits.skuId,
      set: { ...kitValues, updatedAt: new Date() },
    });

  // Replace components (the kit has no stock-ledger history tied to component rows).
  await tx.delete(schema.kitComponents).where(sql`${schema.kitComponents.kitSkuId} = ${skuId}`);
  if (input.components.length)
    await tx.insert(schema.kitComponents).values(
      input.components.map((c, i) => ({
        kitSkuId: skuId,
        componentSkuId: c.skuId,
        quantity: c.quantity,
        optional: c.optional,
        sort: i,
      })),
    );

  const price = fullKitPrice(
    {
      pricingMode: input.pricingMode,
      fixedPricePaise: input.fixedPricePaise,
      discount: input.discount,
      mrpOverride: input.mrpPaise,
    },
    await loadComponentPrices(tx, skuId),
  );
  await tx
    .update(schema.skus)
    .set({ ...price, updatedAt: new Date() })
    .where(sql`${schema.skus.id} = ${skuId}`);

  // School + grade tags so the kit shows on the school page.
  await replaceProductLinks(tx, productId, input.grade != null ? [input.grade] : [], [
    ...(input.schoolId ? [input.schoolId] : []),
    ...(input.schoolIds ?? []),
  ]);
  if (input.termIds !== undefined) await replaceProductTerms(tx, productId, input.termIds);

  await audit({
    action: before ? 'kit.update' : 'kit.create',
    entityType: 'kit',
    entityId: skuId,
    before,
    after: { ...input, skuId, productId, ...price },
  });
  return { productId, skuId, ...price };
}

export async function upsertKit(ctx: AdminContext, raw: KitInput) {
  const input = kitInputSchema.parse(raw);
  const result = await adminTx(ctx, 'catalog.write', (tx, audit) => writeKit(tx, audit, input));
  invalidateCatalog([result.skuId]);
  return result;
}

// ---------------------------------------------------------------- schools

export async function upsertSchool(ctx: AdminContext, raw: SchoolInput) {
  const input = schoolInputSchema.parse(raw);
  const { id, ...fields } = input;
  const values = { ...fields, locationId: fields.locationId ?? null, board: fields.board ?? null };
  return adminTx(ctx, 'schools.write', async (tx, audit) => {
    if (!id) {
      const [row] = await tx.insert(schema.schools).values(values).returning();
      await audit({ action: 'school.create', entityType: 'school', entityId: row!.id, after: row });
      return row!;
    }
    const [before] = await tx
      .select()
      .from(schema.schools)
      .where(sql`${schema.schools.id} = ${id}`)
      .for('update');
    if (!before) throw notFound('school');
    const [row] = await tx
      .update(schema.schools)
      .set({ ...values, updatedAt: new Date() })
      .where(sql`${schema.schools.id} = ${id}`)
      .returning();
    await audit({
      action: 'school.update',
      entityType: 'school',
      entityId: id,
      before,
      after: row,
    });
    return row!;
  });
}

// ---------------------------------------------------------------- bulk delete (D-195)

export interface BulkDeleteResult {
  /** Rows removed for good. */
  deleted: number;
  /** Products or kits still used by orders, stock records, carts or kits: archived instead. */
  archived: number;
  /** Booklists with live pre-orders: closed instead. */
  closed: number;
}

const isDbFkError = (e: unknown) => {
  const err = e as { code?: string; cause?: { code?: string } };
  return (err.cause?.code ?? err.code) === '23503';
};

/**
 * Delete products or kits in bulk (super admins). Anything still referenced is archived, so
 * past orders, invoices and the stock ledger keep their rows (rule 7).
 */
export async function bulkDeleteProducts(
  ctx: AdminContext,
  kind: 'standard' | 'kit',
  ids: readonly string[],
): Promise<BulkDeleteResult> {
  const list = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
  if (!list.length) throw invalid('choose at least one row');
  const out: BulkDeleteResult = { deleted: 0, archived: 0, closed: 0 };
  await adminTx(ctx, 'catalog.delete', async (tx, audit) => {
    const rows = await tx
      .select()
      .from(schema.products)
      .where(
        sql`${schema.products.id} = any(${uuidArray(list)}) and ${schema.products.type} = ${kind}`,
      );
    for (const row of rows) {
      try {
        // A savepoint: if anything still references a SKU, undo just this row.
        await tx.transaction(async (sp) => {
          await sp.delete(schema.products).where(sql`${schema.products.id} = ${row.id}`);
        });
        out.deleted++;
        await audit({
          action: 'product.delete',
          entityType: 'product',
          entityId: row.id,
          before: row,
        });
      } catch (e) {
        if (!isDbFkError(e)) throw e;
        if (row.status !== 'archived') {
          await tx
            .update(schema.products)
            .set({ status: 'archived', updatedAt: new Date() })
            .where(sql`${schema.products.id} = ${row.id}`);
          await audit({
            action: 'product.archive',
            entityType: 'product',
            entityId: row.id,
            before: { status: row.status },
            after: { status: 'archived', reason: 'bulk delete: still in use' },
          });
        }
        out.archived++;
      }
    }
  });
  invalidateCatalog();
  return out;
}

/** Delete booklists in bulk (super admins); lists with live pre-orders are closed instead. */
export async function bulkDeleteBooklists(
  ctx: AdminContext,
  ids: readonly string[],
): Promise<BulkDeleteResult> {
  const list = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 200);
  if (!list.length) throw invalid('choose at least one row');
  const out: BulkDeleteResult = { deleted: 0, archived: 0, closed: 0 };
  await adminTx(ctx, 'catalog.delete', async (tx, audit) => {
    const rows = await tx
      .select()
      .from(schema.booklists)
      .where(sql`${schema.booklists.id} = any(${uuidArray(list)})`);
    for (const row of rows) {
      const [live] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.preorders)
        .where(
          sql`${schema.preorders.booklistId} = ${row.id} and ${schema.preorders.status} in ('open', 'notified')`,
        );
      if ((live?.n ?? 0) > 0) {
        if (row.status !== 'closed') {
          await tx
            .update(schema.booklists)
            .set({ status: 'closed', updatedAt: new Date() })
            .where(sql`${schema.booklists.id} = ${row.id}`);
          await audit({
            action: 'booklist.close',
            entityType: 'booklist',
            entityId: row.id,
            before: { status: row.status },
            after: { status: 'closed', reason: 'bulk delete: live pre-orders' },
          });
        }
        out.closed++;
        continue;
      }
      await tx.delete(schema.booklists).where(sql`${schema.booklists.id} = ${row.id}`);
      if (row.offerCampaignId)
        await tx
          .delete(schema.offerCampaigns)
          .where(sql`${schema.offerCampaigns.id} = ${row.offerCampaignId}`);
      await audit({
        action: 'booklist.delete',
        entityType: 'booklist',
        entityId: row.id,
        before: row,
      });
      out.deleted++;
    }
  });
  pricingChanged();
  return out;
}
