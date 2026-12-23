import { type Database, schema, sql, type Tx, withServiceTx, writeAudit } from '@gk/db';
import { invalidateStock } from '../availability/load';
import { applyMoves, type InvTx, type Move } from '../inventory/ledger';
import { uuidArray } from '../sql';
import { type FxContext, systemActor } from './context';
import { lockShipment, queueNotice, transition } from './transition';

/**
 * Back-orders (DECISIONS D-160). A back-ordered shipment is placed `awaiting_stock` with
 * `held_qty = 0` on its items. When stock is free at its location, the oldest back-orders are
 * filled first: the units are reserved for the order, `held_qty` grows, and once every item is
 * held the shipment moves `awaiting_stock → confirmed` (system) and the customer is told.
 *
 * Runs inside the stock transaction that added the units (receipts, transfers, counts,
 * restocking returns) and from the `backorder-fill` job as a safety net.
 */
export interface FillResult {
  /** Units reserved for back-orders. */
  units: number;
  /** Shipments that became ready to pack. */
  confirmed: string[];
  skuIds: string[];
}

interface Want {
  id: string;
  shipment_id: string;
  shipment_no: string;
  order_id: string;
  location_id: string;
  sku_id: string;
  want: number;
}

async function fillIn(
  tx: Tx,
  move: (moves: readonly Move[]) => Promise<unknown>,
  audit: FxContext['audit'],
  opts: { locationIds?: readonly string[]; skuIds?: readonly string[]; now: Date },
): Promise<FillResult> {
  const where = [sql`s.status = 'awaiting_stock'`, sql`si.held_qty < si.quantity`];
  if (opts.locationIds) {
    if (!opts.locationIds.length) return { units: 0, confirmed: [], skuIds: [] };
    where.push(sql`s.location_id = any(${uuidArray([...opts.locationIds])})`);
  }
  if (opts.skuIds) {
    if (!opts.skuIds.length) return { units: 0, confirmed: [], skuIds: [] };
    where.push(sql`coalesce(si.component_sku_id, oi.sku_id) = any(${uuidArray([...opts.skuIds])})`);
  }
  // Oldest first. Shipments are locked before stock rows, like every fulfilment path.
  const wants = (await tx.execute(sql`
    select si.id, si.shipment_id, s.shipment_no, s.order_id, s.location_id,
           coalesce(si.component_sku_id, oi.sku_id) as sku_id,
           (si.quantity - si.held_qty)::int as want
      from ${schema.shipmentItems} si
      join ${schema.shipments} s on s.id = si.shipment_id
      join ${schema.orderItems} oi on oi.id = si.order_item_id
     where ${sql.join(where, sql` and `)}
     order by s.created_at, s.id, si.id
     for update of s, si`)) as unknown as Want[];
  if (!wants.length) return { units: 0, confirmed: [], skuIds: [] };

  const skuIds = [...new Set(wants.map((w) => w.sku_id))];
  const locIds = [...new Set(wants.map((w) => w.location_id))];
  const levels = (await tx.execute(sql`
    select sku_id, location_id, (on_hand - reserved)::int as free
      from ${schema.inventoryLevels}
     where sku_id = any(${uuidArray(skuIds)}) and location_id = any(${uuidArray(locIds)})
     order by sku_id, location_id
     for update`)) as unknown as { sku_id: string; location_id: string; free: number }[];
  const free = new Map(levels.map((l) => [`${l.sku_id}|${l.location_id}`, Math.max(0, l.free)]));

  const takes: (Want & { take: number })[] = [];
  for (const w of wants) {
    const k = `${w.sku_id}|${w.location_id}`;
    const take = Math.min(w.want, free.get(k) ?? 0);
    if (take <= 0) continue;
    free.set(k, (free.get(k) ?? 0) - take);
    takes.push({ ...w, take });
  }
  if (!takes.length) return { units: 0, confirmed: [], skuIds: [] };

  // One reservation move per shipment and SKU, in (sku, location) order.
  const grouped = new Map<string, Move>();
  for (const t of takes) {
    const k = `${t.sku_id}|${t.location_id}|${t.shipment_id}`;
    const m = grouped.get(k);
    if (m) m.reserved = (m.reserved ?? 0) + t.take;
    else
      grouped.set(k, {
        skuId: t.sku_id,
        locationId: t.location_id,
        type: 'reservation',
        reserved: t.take,
        refType: 'order',
        refId: t.order_id,
        reason: `back-order ${t.shipment_no}`,
      });
  }
  await move([...grouped.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, m]) => m));
  for (const t of takes)
    await tx.execute(
      sql`update ${schema.shipmentItems} set held_qty = held_qty + ${t.take} where id = ${t.id}`,
    );

  const fx: FxContext = {
    tx,
    actor: systemActor('system'),
    now: opts.now,
    skus: new Set(),
    refunds: [],
    audit,
  };
  const confirmed: string[] = [];
  for (const shipmentId of [...new Set(takes.map((t) => t.shipment_id))]) {
    const [{ short }] = (await tx.execute(sql`
      select count(*)::int as short from ${schema.shipmentItems}
       where shipment_id = ${shipmentId} and held_qty < quantity`)) as unknown as [
      { short: number },
    ];
    const units = takes.filter((t) => t.shipment_id === shipmentId).reduce((n, t) => n + t.take, 0);
    await audit({
      action: 'shipment.backorder_fill',
      entityType: 'shipment',
      entityId: shipmentId,
      after: { units, itemsShort: Number(short) },
    });
    if (Number(short) > 0) continue;
    const locked = await lockShipment(fx, shipmentId);
    await transition(fx, locked, { to: 'confirmed', reason: 'back-ordered items arrived' });
    await queueNotice(
      fx,
      locked.order,
      locked.shipment,
      'shipment.backorder_arrived',
      {},
      {
        always: true,
      },
    );
    confirmed.push(shipmentId);
  }
  return { units: takes.reduce((n, t) => n + t.take, 0), confirmed, skuIds };
}

/** Fill back-orders inside a stock transaction that just added units (same transaction). */
export async function fillBackorders(
  inv: InvTx,
  opts: { locationIds?: readonly string[]; skuIds?: readonly string[]; now?: Date } = {},
): Promise<FillResult> {
  return fillIn(
    inv.tx,
    inv.move,
    (e) => inv.audit({ ...e, before: e.before ?? null, after: e.after ?? null }),
    { ...opts, now: opts.now ?? new Date() },
  );
}

/** The `backorder-fill` job: every waiting back-order, in its own transaction. */
export async function runBackorderFill(
  db: Database,
  opts: { now?: Date } = {},
): Promise<FillResult> {
  const actor = { actorType: 'job' as const, actorId: null };
  const out = await withServiceTx(db, (tx) =>
    fillIn(
      tx,
      (moves) => applyMoves(tx, moves, actor),
      (e) =>
        writeAudit(tx, {
          ...e,
          before: e.before ?? null,
          after: e.after ?? null,
          actorType: 'job',
          actorId: null,
        }),
      { now: opts.now ?? new Date() },
    ),
  );
  if (out.units) invalidateStock(out.skuIds);
  return out;
}

/** Waiting back-orders for the admin and store queues: units still owed per SKU and location. */
export async function backorderDemand(
  db: Database,
  opts: { locationId?: string } = {},
): Promise<
  {
    skuId: string;
    skuCode: string;
    title: string;
    locationId: string;
    locationCode: string;
    units: number;
    shipments: number;
    oldest: string;
  }[]
> {
  const rows = (await db.execute(sql`
    select coalesce(si.component_sku_id, oi.sku_id) as sku_id, sk.sku_code, sk.title,
           s.location_id, l.code as location_code,
           sum(si.quantity - si.held_qty)::int as units, count(distinct s.id)::int as shipments,
           min(s.created_at) as oldest
      from ${schema.shipmentItems} si
      join ${schema.shipments} s on s.id = si.shipment_id
      join ${schema.orderItems} oi on oi.id = si.order_item_id
      join ${schema.skus} sk on sk.id = coalesce(si.component_sku_id, oi.sku_id)
      join ${schema.locations} l on l.id = s.location_id
     where s.status = 'awaiting_stock' and si.held_qty < si.quantity
       ${opts.locationId ? sql`and s.location_id = ${opts.locationId}` : sql``}
     group by 1, 2, 3, 4, 5
     order by min(s.created_at)`)) as unknown as {
    sku_id: string;
    sku_code: string;
    title: string;
    location_id: string;
    location_code: string;
    units: number;
    shipments: number;
    oldest: Date | string;
  }[];
  return rows.map((r) => ({
    skuId: r.sku_id,
    skuCode: r.sku_code,
    title: r.title,
    locationId: r.location_id,
    locationCode: r.location_code,
    units: Number(r.units),
    shipments: Number(r.shipments),
    oldest: new Date(r.oldest).toISOString(),
  }));
}
