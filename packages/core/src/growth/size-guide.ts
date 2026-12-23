import { type Executor, schema, sql } from '@gk/db';
import { isPositiveInt, readSetting } from '../settings';

/**
 * Size guide from past orders (DECISIONS D-172). For a product sold in sizes, look at the sizes
 * this family bought before: of this product, else of other products in the same category with
 * the same size labels (a shirt size usually matches the trousers). Children grow, so a size
 * bought `size_step_months` (default 9) or more ago suggests the next size up; a recent one
 * suggests the same size. One suggestion per size bought (a family may have several children),
 * newest first, at most three. Exchanges count: the size the family kept is the one bought.
 */
export const SIZE_STEP_MONTHS = 9;
const LOOKBACK_MONTHS = 36;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SizeSuggestion {
  skuId: string;
  size: string;
  /** What it is based on. */
  fromSize: string;
  fromProduct: string;
  /** Same product (true) or another product in the category. */
  sameProduct: boolean;
  boughtOn: string;
  /** One size up from the size bought. */
  stepUp: boolean;
}

export interface SizeSku {
  id: string;
  size: string;
  active: boolean;
}

export interface SizePurchase {
  size: string;
  productName: string;
  sameProduct: boolean;
  /** Placed at (ISO). */
  placedAt: string;
}

/** Whole months between two dates (pure). */
export function monthsBetween(from: Date, to: Date): number {
  let m =
    (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth();
  if (to.getUTCDate() < from.getUTCDate()) m -= 1;
  return m;
}

/**
 * Pure: suggestions from purchases (newest first) and the product's sizes in their shelf
 * order. Sizes not sold here are skipped; at the largest size it stays the same.
 */
export function suggestSizes(
  skus: readonly SizeSku[],
  purchases: readonly SizePurchase[],
  opts: { now: Date; stepMonths?: number; max?: number },
): SizeSuggestion[] {
  const step = opts.stepMonths ?? SIZE_STEP_MONTHS;
  const order = skus.map((s) => s.size);
  const active = skus.filter((s) => s.active);
  const out: SizeSuggestion[] = [];
  const seenFrom = new Set<string>();
  // Purchases of this product win over other products in the category.
  const sorted = [...purchases].sort(
    (a, b) => Number(b.sameProduct) - Number(a.sameProduct) || b.placedAt.localeCompare(a.placedAt),
  );
  for (const p of sorted) {
    if (seenFrom.has(p.size)) continue;
    seenFrom.add(p.size);
    const at = order.indexOf(p.size);
    if (at < 0) continue;
    const grown = monthsBetween(new Date(p.placedAt), opts.now) >= step;
    // Next active size up when grown (skipping sizes no longer sold), else the same if active.
    const pick = grown
      ? (active.find((s) => order.indexOf(s.size) > at) ?? active.find((s) => s.size === p.size))
      : active.find((s) => s.size === p.size);
    if (!pick || out.some((o) => o.skuId === pick.id)) continue;
    out.push({
      skuId: pick.id,
      size: pick.size,
      fromSize: p.size,
      fromProduct: p.productName,
      sameProduct: p.sameProduct,
      boughtOn: p.placedAt.slice(0, 10),
      stepUp: pick.size !== p.size,
    });
    if (out.length >= (opts.max ?? 3)) break;
  }
  return out;
}

/** Size suggestions for a signed-in shopper on a product page (empty when none apply). */
export async function sizeSuggestions(
  db: Executor,
  userId: string,
  productId: string,
  opts: { now?: Date } = {},
): Promise<SizeSuggestion[]> {
  if (!UUID.test(productId)) return [];
  const now = opts.now ?? new Date();
  const skus = (await db.execute(sql`
    select k.id, k.options->>'size' as size, k.active
      from ${schema.skus} k
     where k.product_id = ${productId} and k.options ? 'size'
     order by k.sort, k.sku_code`)) as unknown as { id: string; size: string; active: boolean }[];
  if (skus.filter((s) => s.active).length < 2) return [];
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - LOOKBACK_MONTHS);
  // The size kept: the exchanged-to SKU when the line was swapped (D-167).
  const rows = (await db.execute(sql`
    with bought as (
      select o.placed_at, coalesce(
               (select x.to_sku_id from ${schema.sizeExchanges} x
                 where x.order_item_id = oi.id and x.status = 'completed'
                 order by x.completed_at desc limit 1), oi.sku_id) as sku_id
        from ${schema.orderItems} oi
        join ${schema.orders} o on o.id = oi.order_id
       where o.user_id = ${userId} and o.status <> 'cancelled'
         and o.placed_at >= ${since.toISOString()})
    select b.placed_at, k.options->>'size' as size, p.name as product_name,
           (p.id = ${productId}) as same_product
      from bought b
      join ${schema.skus} k on k.id = b.sku_id
      join ${schema.products} p on p.id = k.product_id
     where k.options ? 'size'
       and (p.id = ${productId}
            or p.category_id = (select category_id from ${schema.products} where id = ${productId}))
     order by b.placed_at desc
     limit 50`)) as unknown as {
    placed_at: string | Date;
    size: string;
    product_name: string;
    same_product: boolean;
  }[];
  if (!rows.length) return [];
  const stepMonths = await readSetting(db, 'size_step_months', SIZE_STEP_MONTHS, isPositiveInt);
  return suggestSizes(
    skus,
    rows.map((r) => ({
      size: r.size,
      productName: r.product_name,
      sameProduct: !!r.same_product,
      placedAt: new Date(r.placed_at).toISOString(),
    })),
    { now, stepMonths },
  );
}
