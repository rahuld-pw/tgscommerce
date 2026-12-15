import { isAdmin, managerLocationIds, staffLocationIds } from '@gk/auth/roles';
import { type Database, schema, sql, type SQL, type Tx, withUserContext } from '@gk/db';
import type { MovementType } from '@gk/validators';
import { forbidden, notFound } from '../errors';
import type { AdminContext } from '../admin/tx';
import { uuidArray } from '../sql';
import { assertAtLocation, canAtLocation } from './ledger';
import { transferRules } from './transfers';

/**
 * Inventory reads run under the actor's RLS context (store users see only their stores) after
 * the same server-side check the writes use.
 */
function read<T>(ctx: AdminContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withUserContext(ctx.db, { userId: ctx.actor.userId }, fn);
}

const rowsOf = <T>(r: unknown) => r as T[];

export interface InventoryLocation {
  id: string;
  code: string;
  name: string;
  type: 'central_warehouse' | 'school_store';
  city: string;
  canManage: boolean;
}

/** Locations the actor can work at: every active location for admins, else their stores. */
export async function inventoryLocations(ctx: AdminContext): Promise<InventoryLocation[]> {
  const admin = isAdmin(ctx.actor);
  const ids = staffLocationIds(ctx.actor);
  if (!admin && !ids.length) return [];
  const managed = new Set(managerLocationIds(ctx.actor));
  const rows = await ctx.db
    .select({
      id: schema.locations.id,
      code: schema.locations.code,
      name: schema.locations.name,
      type: schema.locations.type,
      city: schema.locations.city,
    })
    .from(schema.locations)
    .where(
      admin
        ? sql`${schema.locations.active}`
        : sql`${schema.locations.id} = any(${uuidArray(ids)})`,
    )
    .orderBy(schema.locations.type, schema.locations.name);
  return rows.map((r) => ({ ...r, canManage: admin || managed.has(r.id) }));
}

export async function inventoryLocation(ctx: AdminContext, locationId: string) {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const all = await inventoryLocations(ctx);
  const loc = all.find((l) => l.id === locationId);
  if (!loc) throw notFound('location');
  return loc;
}

export interface StockRow {
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  isKit: boolean;
  onHand: number;
  reserved: number;
  available: number;
  inTransitIn: number;
  reorderLevel: number;
  low: boolean;
}

const stockCols = sql`
  s.id as "skuId", s.sku_code as "skuCode", s.title, p.name as "productName",
  (k.sku_id is not null) as "isKit",
  coalesce(l.on_hand, 0)::int as "onHand", coalesce(l.reserved, 0)::int as reserved,
  coalesce(l.on_hand - l.reserved, 0)::int as available,
  coalesce(l.in_transit_in, 0)::int as "inTransitIn", coalesce(l.reorder_level, 0)::int as "reorderLevel",
  coalesce(l.reorder_level > 0 and l.on_hand - l.reserved <= l.reorder_level, false) as low`;

/**
 * Stock at one location. Without a search only SKUs with a level row are listed; a search also
 * finds SKUs never stocked here (so they can be adjusted or counted).
 */
export async function locationStock(
  ctx: AdminContext,
  locationId: string,
  opts: { q?: string; low?: boolean; page?: number; pageSize?: number } = {},
): Promise<{ rows: StockRow[]; total: number; page: number; pageSize: number }> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const pageSize = Math.min(opts.pageSize ?? 50, 200);
  const page = Math.max(opts.page ?? 1, 1);
  const q = opts.q?.trim();
  const where: SQL[] = [sql`(k.sku_id is null or k.stock_mode = 'preassembled')`];
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    where.push(sql`(s.sku_code ilike ${like} or p.name ilike ${like} or s.title ilike ${like})`);
  } else where.push(sql`l.sku_id is not null`);
  if (opts.low) where.push(sql`l.reorder_level > 0 and l.on_hand - l.reserved <= l.reorder_level`);
  const from = sql`
    from ${schema.skus} s
    join ${schema.products} p on p.id = s.product_id
    left join ${schema.kits} k on k.sku_id = s.id
    left join ${schema.inventoryLevels} l on l.sku_id = s.id and l.location_id = ${locationId}
    where ${sql.join(where, sql` and `)}`;
  return read(ctx, async (tx) => {
    const rows = rowsOf<StockRow>(
      await tx.execute(sql`select ${stockCols} ${from}
        order by low desc, p.name, s.sort, s.sku_code
        limit ${pageSize} offset ${(page - 1) * pageSize}`),
    );
    const [c] = rowsOf<{ n: number }>(await tx.execute(sql`select count(*)::int as n ${from}`));
    return { rows, total: c?.n ?? 0, page, pageSize };
  });
}

export interface MovementRow {
  id: number;
  createdAt: Date;
  type: MovementType;
  onHandDelta: number;
  reservedDelta: number;
  refType: string;
  refId: string | null;
  reason: string | null;
  actorType: string;
  actorName: string | null;
  skuId: string;
  skuCode: string;
  skuTitle: string;
  locationId: string;
  locationCode: string;
}

/**
 * Ledger view, newest first, keyset-paged by id. Without a location the actor must be an
 * admin (store users always pass their location).
 */
export async function listMovements(
  ctx: AdminContext,
  opts: {
    locationId?: string;
    skuId?: string;
    type?: MovementType;
    beforeId?: number;
    limit?: number;
  } = {},
): Promise<{ rows: MovementRow[]; nextBeforeId: number | null }> {
  if (opts.locationId) assertAtLocation(ctx.actor, opts.locationId, 'staff');
  else if (!isAdmin(ctx.actor)) throw forbidden('choose a location');
  const limit = Math.min(opts.limit ?? 100, 500);
  const where: SQL[] = [sql`true`];
  if (opts.locationId) where.push(sql`m.location_id = ${opts.locationId}`);
  if (opts.skuId) where.push(sql`m.sku_id = ${opts.skuId}`);
  if (opts.type) where.push(sql`m.type = ${opts.type}`);
  if (opts.beforeId) where.push(sql`m.id < ${opts.beforeId}`);
  return read(ctx, async (tx) => {
    const rows = rowsOf<MovementRow>(
      await tx.execute(sql`
        select m.id::int as id, m.created_at as "createdAt", m.type,
               m.qty_on_hand_delta as "onHandDelta", m.qty_reserved_delta as "reservedDelta",
               m.ref_type as "refType", m.ref_id as "refId", m.reason, m.actor_type as "actorType",
               coalesce(pr.full_name, pr.email) as "actorName",
               m.sku_id as "skuId", s.sku_code as "skuCode", s.title as "skuTitle",
               m.location_id as "locationId", lc.code as "locationCode"
        from ${schema.inventoryMovements} m
        join ${schema.skus} s on s.id = m.sku_id
        join ${schema.locations} lc on lc.id = m.location_id
        left join ${schema.profiles} pr on pr.id = m.actor_id
        where ${sql.join(where, sql` and `)}
        order by m.id desc limit ${limit + 1}`),
    ).map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
    const more = rows.length > limit;
    const page = more ? rows.slice(0, limit) : rows;
    return { rows: page, nextBeforeId: more ? page[page.length - 1]!.id : null };
  });
}

export async function skuStockDetail(ctx: AdminContext, locationId: string, skuId: string) {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const level = await read(ctx, async (tx) => {
    const [row] = rowsOf<StockRow & { avgCostPaise: number | null }>(
      await tx.execute(sql`
        select ${stockCols}, c.avg_cost_paise as "avgCostPaise"
        from ${schema.skus} s
        join ${schema.products} p on p.id = s.product_id
        left join ${schema.kits} k on k.sku_id = s.id
        left join ${schema.inventoryLevels} l on l.sku_id = s.id and l.location_id = ${locationId}
        left join ${schema.skuLocationCosts} c on c.sku_id = s.id and c.location_id = ${locationId}
        where s.id = ${skuId} and (k.sku_id is null or k.stock_mode = 'preassembled')`),
    );
    return row;
  });
  if (!level) throw notFound('SKU');
  const movements = await listMovements(ctx, { locationId, skuId, limit: 50 });
  return { level, movements: movements.rows };
}

export interface ReorderRow {
  locationId: string;
  locationCode: string;
  locationName: string;
  skuId: string;
  skuCode: string;
  title: string;
  productName: string;
  onHand: number;
  reserved: number;
  available: number;
  inTransitIn: number;
  reorderLevel: number;
  /** Units to order or transfer to get back to 2 × reorder level (DECISIONS D-040). */
  suggestedQty: number;
}

/**
 * Low-stock / reorder report: SKUs whose available stock is at or below the reorder level.
 * Admins see every location (or one); store users must name their location.
 */
export async function reorderReport(
  ctx: AdminContext,
  opts: { locationId?: string } = {},
): Promise<ReorderRow[]> {
  if (opts.locationId) assertAtLocation(ctx.actor, opts.locationId, 'staff');
  else if (!isAdmin(ctx.actor)) throw forbidden('choose a location');
  return read(ctx, async (tx) =>
    rowsOf<ReorderRow>(
      await tx.execute(sql`
        select l.location_id as "locationId", lc.code as "locationCode", lc.name as "locationName",
               s.id as "skuId", s.sku_code as "skuCode", s.title, p.name as "productName",
               l.on_hand as "onHand", l.reserved, (l.on_hand - l.reserved)::int as available,
               l.in_transit_in as "inTransitIn", l.reorder_level as "reorderLevel",
               greatest(2 * l.reorder_level - (l.on_hand - l.reserved) - l.in_transit_in, 0)::int as "suggestedQty"
        from ${schema.inventoryLevels} l
        join ${schema.skus} s on s.id = l.sku_id
        join ${schema.products} p on p.id = s.product_id
        join ${schema.locations} lc on lc.id = l.location_id
        where l.reorder_level > 0 and l.on_hand - l.reserved <= l.reorder_level
          and s.active and p.status = 'active' and lc.active
          ${opts.locationId ? sql`and l.location_id = ${opts.locationId}` : sql``}
        order by lc.type, lc.name, (l.on_hand - l.reserved) - l.reorder_level, s.sku_code`),
    ),
  );
}

export interface LocationSummary {
  locationId: string;
  code: string;
  name: string;
  type: string;
  skus: number;
  units: number;
  reserved: number;
  inTransitIn: number;
  lowStock: number;
  pendingTransfers: number;
  openCounts: number;
}

/** Per-location totals for the admin inventory page and the store chooser. */
export async function inventorySummary(ctx: AdminContext): Promise<LocationSummary[]> {
  const locs = await inventoryLocations(ctx);
  if (!locs.length) return [];
  const ids = locs.map((l) => l.id);
  return read(ctx, async (tx) =>
    rowsOf<LocationSummary>(
      await tx.execute(sql`
        select lc.id as "locationId", lc.code, lc.name, lc.type,
          (select count(*) from ${schema.inventoryLevels} l where l.location_id = lc.id and l.on_hand > 0)::int as skus,
          (select coalesce(sum(l.on_hand), 0) from ${schema.inventoryLevels} l where l.location_id = lc.id)::int as units,
          (select coalesce(sum(l.reserved), 0) from ${schema.inventoryLevels} l where l.location_id = lc.id)::int as reserved,
          (select coalesce(sum(l.in_transit_in), 0) from ${schema.inventoryLevels} l where l.location_id = lc.id)::int as "inTransitIn",
          (select count(*) from ${schema.inventoryLevels} l join ${schema.skus} s on s.id = l.sku_id
             where l.location_id = lc.id and s.active and l.reorder_level > 0
               and l.on_hand - l.reserved <= l.reorder_level)::int as "lowStock",
          (select count(*) from ${schema.stockTransfers} t
             where (t.from_location_id = lc.id or t.to_location_id = lc.id)
               and t.status in ('requested', 'approved', 'dispatched'))::int as "pendingTransfers",
          (select count(*) from ${schema.stockCounts} c
             where c.location_id = lc.id and c.status in ('draft', 'submitted'))::int as "openCounts"
        from ${schema.locations} lc
        where lc.id = any(${uuidArray(ids)})
        order by lc.type, lc.name`),
    ),
  );
}

// ---------------------------------------------------------------- transfers

export interface TransferRow {
  id: string;
  transferNo: string;
  status: 'requested' | 'approved' | 'dispatched' | 'received' | 'cancelled';
  fromLocationId: string;
  fromCode: string;
  toLocationId: string;
  toCode: string;
  lines: number;
  units: number;
  createdAt: Date;
  updatedAt: Date;
}

export async function listTransfers(
  ctx: AdminContext,
  opts: { locationId?: string; status?: TransferRow['status'] | 'open'; limit?: number } = {},
): Promise<TransferRow[]> {
  if (opts.locationId) assertAtLocation(ctx.actor, opts.locationId, 'staff');
  else if (!isAdmin(ctx.actor)) throw forbidden('choose a location');
  const where: SQL[] = [sql`true`];
  if (opts.locationId) {
    where.push(
      sql`(t.from_location_id = ${opts.locationId} or t.to_location_id = ${opts.locationId})`,
    );
  }
  if (opts.status === 'open') where.push(sql`t.status in ('requested', 'approved', 'dispatched')`);
  else if (opts.status) where.push(sql`t.status = ${opts.status}`);
  return read(ctx, async (tx) =>
    rowsOf<TransferRow>(
      await tx.execute(sql`
        select t.id, t.transfer_no as "transferNo", t.status,
               t.from_location_id as "fromLocationId", f.code as "fromCode",
               t.to_location_id as "toLocationId", d.code as "toCode",
               (select count(*) from ${schema.stockTransferItems} i where i.transfer_id = t.id)::int as lines,
               (select coalesce(sum(i.qty_requested), 0) from ${schema.stockTransferItems} i where i.transfer_id = t.id)::int as units,
               t.created_at as "createdAt", t.updated_at as "updatedAt"
        from ${schema.stockTransfers} t
        join ${schema.locations} f on f.id = t.from_location_id
        join ${schema.locations} d on d.id = t.to_location_id
        where ${sql.join(where, sql` and `)}
        order by (t.status in ('requested', 'approved', 'dispatched')) desc, t.created_at desc
        limit ${Math.min(opts.limit ?? 100, 500)}`),
    ).map((r) => ({ ...r, createdAt: new Date(r.createdAt), updatedAt: new Date(r.updatedAt) })),
  );
}

export async function transferDetail(ctx: AdminContext, transferId: string) {
  const data = await read(ctx, async (tx) => {
    const [t] = rowsOf<
      TransferRow & {
        fromName: string;
        toName: string;
        notes: string | null;
        requestedByName: string | null;
        approvedByName: string | null;
        dispatchedAt: Date | null;
        receivedAt: Date | null;
      }
    >(
      await tx.execute(sql`
        select t.id, t.transfer_no as "transferNo", t.status, t.notes,
               t.from_location_id as "fromLocationId", f.code as "fromCode", f.name as "fromName",
               t.to_location_id as "toLocationId", d.code as "toCode", d.name as "toName",
               coalesce(rq.full_name, rq.email) as "requestedByName",
               coalesce(ap.full_name, ap.email) as "approvedByName",
               t.created_at as "createdAt", t.updated_at as "updatedAt",
               t.dispatched_at as "dispatchedAt", t.received_at as "receivedAt", 0 as lines, 0 as units
        from ${schema.stockTransfers} t
        join ${schema.locations} f on f.id = t.from_location_id
        join ${schema.locations} d on d.id = t.to_location_id
        left join ${schema.profiles} rq on rq.id = t.requested_by
        left join ${schema.profiles} ap on ap.id = t.approved_by
        where t.id = ${transferId}`),
    );
    if (!t) return null;
    const items = rowsOf<{
      id: string;
      skuId: string;
      skuCode: string;
      title: string;
      qtyRequested: number;
      qtyDispatched: number | null;
      qtyReceived: number | null;
      discrepancyNote: string | null;
    }>(
      await tx.execute(sql`
        select i.id, i.sku_id as "skuId", s.sku_code as "skuCode", s.title,
               i.qty_requested as "qtyRequested", i.qty_dispatched as "qtyDispatched",
               i.qty_received as "qtyReceived", i.discrepancy_note as "discrepancyNote"
        from ${schema.stockTransferItems} i join ${schema.skus} s on s.id = i.sku_id
        where i.transfer_id = ${transferId} order by s.sku_code`),
    );
    return { t, items };
  });
  if (!data) throw notFound('transfer');
  const { t, items } = data;
  const open = (s: TransferRow['status'][]) => s.includes(t.status);
  return {
    transfer: {
      ...t,
      lines: items.length,
      units: items.reduce((n, i) => n + i.qtyRequested, 0),
      createdAt: new Date(t.createdAt),
      updatedAt: new Date(t.updatedAt),
      dispatchedAt: t.dispatchedAt ? new Date(t.dispatchedAt) : null,
      receivedAt: t.receivedAt ? new Date(t.receivedAt) : null,
    },
    items,
    can: {
      approve: open(['requested']) && transferRules.canApprove(ctx.actor, t),
      dispatch: open(['approved']) && transferRules.canDispatch(ctx.actor, t),
      receive: open(['dispatched']) && transferRules.canReceive(ctx.actor, t),
      cancel: open(['requested', 'approved']) && transferRules.canCancel(ctx.actor, t),
    },
  };
}

// ---------------------------------------------------------------- counts

export interface CountRow {
  id: string;
  status: 'draft' | 'submitted' | 'approved' | 'rejected';
  scopeNote: string | null;
  countedByName: string | null;
  approvedByName: string | null;
  items: number;
  counted: number;
  variances: number;
  createdAt: Date;
  submittedAt: Date | null;
  approvedAt: Date | null;
}

const countCols = sql`
  c.id, c.status, c.scope_note as "scopeNote",
  coalesce(cb.full_name, cb.email) as "countedByName", coalesce(ab.full_name, ab.email) as "approvedByName",
  (select count(*) from ${schema.stockCountItems} i where i.count_id = c.id)::int as items,
  (select count(i.counted_qty) from ${schema.stockCountItems} i where i.count_id = c.id)::int as counted,
  (select count(*) from ${schema.stockCountItems} i where i.count_id = c.id
     and i.counted_qty is not null and i.counted_qty <> i.system_qty)::int as variances,
  c.created_at as "createdAt", c.submitted_at as "submittedAt", c.approved_at as "approvedAt"`;

function countDates<T extends CountRow>(r: T): T {
  return {
    ...r,
    createdAt: new Date(r.createdAt),
    submittedAt: r.submittedAt ? new Date(r.submittedAt) : null,
    approvedAt: r.approvedAt ? new Date(r.approvedAt) : null,
  };
}

export async function listCounts(ctx: AdminContext, locationId: string): Promise<CountRow[]> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  return read(ctx, async (tx) =>
    rowsOf<CountRow>(
      await tx.execute(sql`
        select ${countCols}
        from ${schema.stockCounts} c
        left join ${schema.profiles} cb on cb.id = c.counted_by
        left join ${schema.profiles} ab on ab.id = c.approved_by
        where c.location_id = ${locationId}
        order by (c.status in ('draft', 'submitted')) desc, c.created_at desc limit 100`),
    ).map(countDates),
  );
}

export async function countDetail(ctx: AdminContext, countId: string) {
  const data = await read(ctx, async (tx) => {
    const [c] = rowsOf<CountRow & { locationId: string }>(
      await tx.execute(sql`
        select ${countCols}, c.location_id as "locationId"
        from ${schema.stockCounts} c
        left join ${schema.profiles} cb on cb.id = c.counted_by
        left join ${schema.profiles} ab on ab.id = c.approved_by
        where c.id = ${countId}`),
    );
    if (!c) return null;
    const items = rowsOf<{
      id: string;
      skuId: string;
      skuCode: string;
      title: string;
      productName: string;
      systemQty: number;
      countedQty: number | null;
      variance: number | null;
    }>(
      await tx.execute(sql`
        select i.id, i.sku_id as "skuId", s.sku_code as "skuCode", s.title, p.name as "productName",
               i.system_qty as "systemQty", i.counted_qty as "countedQty", i.variance
        from ${schema.stockCountItems} i
        join ${schema.skus} s on s.id = i.sku_id
        join ${schema.products} p on p.id = s.product_id
        where i.count_id = ${countId}
        order by p.name, s.sort, s.sku_code`),
    );
    return { c, items };
  });
  if (!data) throw notFound('stock count');
  const { c, items } = data;
  assertAtLocation(ctx.actor, c.locationId, 'staff');
  return {
    count: countDates(c),
    items,
    can: {
      edit: c.status === 'draft',
      decide: c.status === 'submitted' && canAtLocation(ctx.actor, c.locationId, 'manager'),
    },
  };
}

// ---------------------------------------------------------------- kits

export interface KitBuildOption {
  kitSkuId: string;
  skuCode: string;
  name: string;
  onHand: number;
  /** How many more could be built from component stock available here. */
  buildable: number;
  components: { skuCode: string; title: string; qty: number; available: number }[];
}

export async function kitBuildOptions(
  ctx: AdminContext,
  locationId: string,
): Promise<KitBuildOption[]> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  return read(ctx, async (tx) => {
    const rows = rowsOf<{
      kitSkuId: string;
      kitCode: string;
      name: string;
      onHand: number;
      skuCode: string;
      title: string;
      qty: number;
      available: number;
    }>(
      await tx.execute(sql`
        select k.sku_id as "kitSkuId", ks.sku_code as "kitCode", p.name,
               coalesce(kl.on_hand, 0)::int as "onHand",
               cs.sku_code as "skuCode", cs.title, kc.quantity as qty,
               coalesce(cl.on_hand - cl.reserved, 0)::int as available
        from ${schema.kits} k
        join ${schema.skus} ks on ks.id = k.sku_id
        join ${schema.products} p on p.id = ks.product_id
        join ${schema.kitComponents} kc on kc.kit_sku_id = k.sku_id
        join ${schema.skus} cs on cs.id = kc.component_sku_id
        left join ${schema.inventoryLevels} kl on kl.sku_id = k.sku_id and kl.location_id = ${locationId}
        left join ${schema.inventoryLevels} cl on cl.sku_id = kc.component_sku_id and cl.location_id = ${locationId}
        where k.stock_mode = 'preassembled' and p.status = 'active'
        order by p.name, kc.sort, cs.sku_code`),
    );
    const out = new Map<string, KitBuildOption>();
    for (const r of rows) {
      let k = out.get(r.kitSkuId);
      if (!k) {
        k = {
          kitSkuId: r.kitSkuId,
          skuCode: r.kitCode,
          name: r.name,
          onHand: r.onHand,
          buildable: Number.MAX_SAFE_INTEGER,
          components: [],
        };
        out.set(r.kitSkuId, k);
      }
      k.components.push({ skuCode: r.skuCode, title: r.title, qty: r.qty, available: r.available });
      k.buildable = Math.min(k.buildable, Math.max(Math.floor(r.available / r.qty), 0));
    }
    return [...out.values()];
  });
}

// ---------------------------------------------------------------- receipts

export async function listReceipts(ctx: AdminContext, locationId: string) {
  assertAtLocation(ctx.actor, locationId, 'staff');
  return read(ctx, async (tx) =>
    rowsOf<{
      id: string;
      supplierName: string;
      invoiceNo: string | null;
      invoiceDate: string | null;
      lines: number;
      units: number;
      receivedByName: string | null;
      createdAt: Date;
    }>(
      await tx.execute(sql`
        select r.id, r.supplier_name as "supplierName", r.invoice_no as "invoiceNo",
               r.invoice_date::text as "invoiceDate",
               (select count(*) from ${schema.purchaseReceiptItems} i where i.receipt_id = r.id)::int as lines,
               (select coalesce(sum(i.quantity), 0) from ${schema.purchaseReceiptItems} i where i.receipt_id = r.id)::int as units,
               coalesce(pr.full_name, pr.email) as "receivedByName", r.created_at as "createdAt"
        from ${schema.purchaseReceipts} r
        left join ${schema.profiles} pr on pr.id = r.received_by
        where r.location_id = ${locationId}
        order by r.created_at desc limit 50`),
    ).map((r) => ({ ...r, createdAt: new Date(r.createdAt) })),
  );
}

// ---------------------------------------------------------------- reconciliation

export interface ReconcileResult {
  /** (sku, location) rows whose on_hand/reserved differ from the ledger sums. */
  ledgerMismatches: number;
  /** (sku, location) rows whose in_transit_in differs from dispatched transfers. */
  inTransitMismatches: number;
}

/** Check levels against the ledger and transfers. Read-only; service path (job/admin). */
export async function reconcileInventory(db: Database): Promise<ReconcileResult> {
  return db.transaction(async (tx) => {
    const [a] = rowsOf<{ n: number }>(
      await tx.execute(sql`select app.rebuild_inventory_levels(false) as n`),
    );
    const [b] = rowsOf<{ n: number }>(
      await tx.execute(sql`select app.in_transit_mismatches() as n`),
    );
    return { ledgerMismatches: Number(a?.n ?? 0), inTransitMismatches: Number(b?.n ?? 0) };
  });
}

/** Active locations a transfer can come from or go to (names and codes are public). */
export async function transferPartners(db: Database) {
  return db
    .select({
      id: schema.locations.id,
      code: schema.locations.code,
      name: schema.locations.name,
      type: schema.locations.type,
    })
    .from(schema.locations)
    .where(sql`${schema.locations.active}`)
    .orderBy(schema.locations.type, schema.locations.name);
}

/** Active categories for scoping a stock count, in tree order. */
export async function countCategories(db: Database) {
  return db
    .select({
      id: schema.categories.id,
      name: schema.categories.name,
      path: schema.categories.path,
    })
    .from(schema.categories)
    .where(sql`${schema.categories.active}`)
    .orderBy(schema.categories.path);
}
