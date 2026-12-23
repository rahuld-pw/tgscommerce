import { type Executor, schema, sql } from '@gk/db';
import { uuidArray } from '../sql';
import { TtlCache } from '../cache';
import { invalidateSkuPricing } from '../pricing/load';
import type { SkuStockInfo } from './compute';

/** SKU metadata (activity, kit structure): changes rarely; cleared by catalogue admin writes. */
type SkuMeta =
  | { kind: 'standard' | 'preassembled_kit'; active: boolean; backorderDays: number | null }
  | {
      kind: 'virtual_kit';
      active: boolean;
      components: {
        componentSkuId: string;
        quantity: number;
        optional: boolean;
        active: boolean;
      }[];
    };

export const STOCK_TTL_MS = 60_000;
const metaCache = new TtlCache<string, SkuMeta>(STOCK_TTL_MS, 50_000);
/** skuId → (locationId → available units). SPEC §13: cached 60 s, invalidated on stock change. */
const stockCache = new TtlCache<string, ReadonlyMap<string, number>>(STOCK_TTL_MS, 50_000);

export function invalidateStock(skuIds?: readonly string[]): void {
  if (!skuIds) return stockCache.clear();
  for (const id of skuIds) stockCache.delete(id);
}

export function invalidateCatalogMeta(): void {
  metaCache.clear();
  // Prices, GST, weights and category/school/grade links feed pricing too.
  invalidateSkuPricing();
}

async function loadMeta(
  db: Executor,
  skuIds: string[],
  fresh: boolean,
): Promise<Map<string, SkuMeta>> {
  const out = new Map<string, SkuMeta>();
  const missing: string[] = [];
  for (const id of skuIds) {
    const hit = fresh ? undefined : metaCache.get(id);
    if (hit) out.set(id, hit);
    else missing.push(id);
  }
  if (missing.length === 0) return out;

  const rows = (await db.execute<{
    id: string;
    active: boolean;
    kit_mode: 'virtual' | 'preassembled' | 'packed' | null;
    backorder_days: number | null;
  }>(sql`
    select s.id, (s.active and p.status = 'active') as active, k.stock_mode as kit_mode,
           s.backorder_days
    from ${schema.skus} s
    join ${schema.products} p on p.id = s.product_id
    left join ${schema.kits} k on k.sku_id = s.id
    where s.id = any(${uuidArray(missing)})`)) as unknown as {
    id: string;
    active: boolean;
    kit_mode: 'virtual' | 'preassembled' | 'packed' | null;
    backorder_days: number | null;
  }[];

  const virtualIds = rows.filter((r) => r.kit_mode === 'virtual').map((r) => r.id);
  const comps = virtualIds.length
    ? ((await db.execute<{
        kit_sku_id: string;
        component_sku_id: string;
        quantity: number;
        optional: boolean;
        active: boolean;
      }>(sql`
        select kc.kit_sku_id, kc.component_sku_id, kc.quantity, kc.optional, (s.active and p.status = 'active') as active
        from ${schema.kitComponents} kc
        join ${schema.skus} s on s.id = kc.component_sku_id
        join ${schema.products} p on p.id = s.product_id
        where kc.kit_sku_id = any(${uuidArray(virtualIds)})
        order by kc.sort`)) as unknown as {
        kit_sku_id: string;
        component_sku_id: string;
        quantity: number;
        optional: boolean;
        active: boolean;
      }[])
    : [];

  for (const r of rows) {
    let meta: SkuMeta;
    if (r.kit_mode === 'virtual') {
      meta = {
        kind: 'virtual_kit',
        active: r.active,
        components: comps
          .filter((c) => c.kit_sku_id === r.id)
          .map((c) => ({
            componentSkuId: c.component_sku_id,
            quantity: c.quantity,
            optional: c.optional,
            active: c.active,
          })),
      };
    } else {
      meta = {
        kind: r.kit_mode === 'preassembled' ? 'preassembled_kit' : 'standard',
        active: r.active,
        // Back-orders only for SKUs with their own stock line (not assembled kits).
        backorderDays: r.kit_mode === 'preassembled' ? null : (r.backorder_days ?? null),
      };
    }
    metaCache.set(r.id, meta);
    out.set(r.id, meta);
  }
  return out;
}

async function loadStock(
  db: Executor,
  skuIds: string[],
  fresh: boolean,
): Promise<Map<string, ReadonlyMap<string, number>>> {
  const out = new Map<string, ReadonlyMap<string, number>>();
  const missing: string[] = [];
  for (const id of skuIds) {
    const hit = fresh ? undefined : stockCache.get(id);
    if (hit) out.set(id, hit);
    else missing.push(id);
  }
  if (missing.length === 0) return out;
  const rows = (await db.execute<{ sku_id: string; location_id: string; available: number }>(sql`
    select sku_id, location_id, (on_hand - reserved)::int as available
    from ${schema.inventoryLevels}
    where sku_id = any(${uuidArray(missing)})`)) as unknown as {
    sku_id: string;
    location_id: string;
    available: number;
  }[];
  const grouped = new Map<string, Map<string, number>>(missing.map((id) => [id, new Map()]));
  for (const r of rows) grouped.get(r.sku_id)!.set(r.location_id, r.available);
  for (const [id, m] of grouped) {
    stockCache.set(id, m);
    out.set(id, m);
  }
  return out;
}

/** Load everything computeAvailability needs for these SKUs. `fresh` bypasses caches (checkout). */
export async function loadSkuStock(
  db: Executor,
  skuIds: string[],
  opts: { fresh?: boolean } = {},
): Promise<{
  skus: Map<string, SkuStockInfo>;
  componentStock: Map<string, ReadonlyMap<string, number>>;
}> {
  const fresh = !!opts.fresh;
  const unique = [...new Set(skuIds)];
  const meta = await loadMeta(db, unique, fresh);
  const componentIds = [...meta.values()].flatMap((m) =>
    m.kind === 'virtual_kit' ? m.components.map((c) => c.componentSkuId) : [],
  );
  const stockIds = [
    ...unique.filter((id) => meta.get(id)?.kind !== 'virtual_kit'),
    ...componentIds,
  ];
  const stock = await loadStock(db, stockIds, fresh);

  const skus = new Map<string, SkuStockInfo>();
  for (const [id, m] of meta) {
    if (m.kind === 'virtual_kit') skus.set(id, m);
    else
      skus.set(id, {
        kind: m.kind,
        active: m.active,
        stock: stock.get(id) ?? new Map(),
        ...(m.backorderDays ? { backorderDays: m.backorderDays } : {}),
      });
  }
  const componentStock = new Map<string, ReadonlyMap<string, number>>();
  for (const id of componentIds) componentStock.set(id, stock.get(id) ?? new Map());
  return { skus, componentStock };
}
