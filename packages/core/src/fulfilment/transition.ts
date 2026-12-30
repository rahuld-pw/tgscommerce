import { schema, sql } from '@gk/db';
import { DomainError, forbidden, notFound } from '../errors';
import { awardOrderPoints } from '../growth/loyalty';
import { enqueueNotices } from '../notifications/enqueue';
import { applyMoves, type Move } from '../inventory/ledger';
import { uuidArray } from '../sql';
import { type FxContext, ledgerActor, rolesFor } from './context';
import {
  allowedBy,
  commitsStock,
  deriveOrderStatus,
  type FulfilmentMode,
  type OrderStatus,
  type ShipmentStatus,
  type Who,
} from './machine';

export type ShipmentRow = typeof schema.shipments.$inferSelect;
export type OrderRow = typeof schema.orders.$inferSelect;

export interface ShipmentItemStock {
  id: string;
  orderItemId: string;
  /** The stock SKU (kit component or the order item's SKU). */
  skuId: string;
  quantity: number;
  heldQty: number;
  sourceLocationId: string | null;
  openBoxResult: 'pending' | 'ok' | 'rejected';
}

export class InvalidTransitionError extends DomainError {
  constructor(from: ShipmentStatus, to: ShipmentStatus, mode: FulfilmentMode) {
    super('invalid_transition', `a ${mode} shipment cannot move from ${from} to ${to}`, 409, {
      from,
      to,
      mode,
    });
  }
}

/** Lock a shipment and its order for a fulfilment write. */
export async function lockShipment(
  fx: FxContext,
  shipmentId: string,
): Promise<{ shipment: ShipmentRow; order: OrderRow }> {
  const [shipment] = await fx.tx
    .select()
    .from(schema.shipments)
    .where(sql`${schema.shipments.id} = ${shipmentId}`)
    .for('update');
  if (!shipment) throw notFound('shipment');
  const [order] = await fx.tx
    .select()
    .from(schema.orders)
    .where(sql`${schema.orders.id} = ${shipment.orderId}`)
    .for('update');
  if (!order) throw notFound('order');
  return { shipment, order };
}

export async function shipmentStock(
  fx: FxContext,
  shipmentId: string,
): Promise<ShipmentItemStock[]> {
  const rows = (await fx.tx.execute(sql`
    select si.id, si.order_item_id, coalesce(si.component_sku_id, oi.sku_id) as sku_id,
           si.quantity, si.held_qty, si.source_location_id, si.open_box_result
      from ${schema.shipmentItems} si
      join ${schema.orderItems} oi on oi.id = si.order_item_id
     where si.shipment_id = ${shipmentId}
     order by si.id
       for update of si`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    id: r.id as string,
    orderItemId: r.order_item_id as string,
    skuId: r.sku_id as string,
    quantity: Number(r.quantity),
    heldQty: Number(r.held_qty),
    sourceLocationId: (r.source_location_id as string | null) ?? null,
    openBoxResult: r.open_box_result as ShipmentItemStock['openBoxResult'],
  }));
}

async function setHeld(fx: FxContext, ids: string[], held: 'zero' | 'full') {
  if (!ids.length) return;
  await fx.tx.execute(sql`
    update ${schema.shipmentItems}
       set held_qty = ${held === 'zero' ? sql`0` : sql`quantity`}
     where id = any(${uuidArray(ids)})`);
}

async function move(fx: FxContext, moves: Move[]) {
  if (!moves.length) return;
  await applyMoves(fx.tx, moves, ledgerActor(fx.actor));
  for (const m of moves) fx.skus.add(m.skuId);
}

/** Goods leave the location: on hand and reserved drop together (`sale`). */
async function commitStock(fx: FxContext, s: ShipmentRow, items: ShipmentItemStock[]) {
  const short = items.filter((i) => i.heldQty < i.quantity);
  if (short.length)
    throw new DomainError(
      'stock_not_here',
      'some items have not arrived at this location yet',
      409,
      {
        items: short.map((i) => i.id),
      },
    );
  await move(
    fx,
    items.map((i) => ({
      skuId: i.skuId,
      locationId: s.locationId,
      type: 'sale',
      onHand: -i.quantity,
      reserved: -i.quantity,
      refType: 'order',
      refId: s.orderId,
      reason: s.shipmentNo,
    })),
  );
  await setHeld(
    fx,
    items.map((i) => i.id),
    'zero',
  );
}

/** Cancel/expire before the goods left: drop the holds, stop pending consolidation transfers. */
async function releaseStock(
  fx: FxContext,
  s: ShipmentRow,
  items: ShipmentItemStock[],
  why: string,
) {
  const held = items.filter((i) => i.heldQty > 0);
  await move(
    fx,
    held.map((i) => ({
      skuId: i.skuId,
      locationId: s.locationId,
      type: 'release',
      reserved: -i.heldQty,
      refType: 'order',
      refId: s.orderId,
      reason: `${s.shipmentNo} ${why}`,
    })),
  );
  await setHeld(
    fx,
    held.map((i) => i.id),
    'zero',
  );

  const transfers = await fx.tx
    .select()
    .from(schema.stockTransfers)
    .where(
      sql`${schema.stockTransfers.orderId} = ${s.orderId} and ${schema.stockTransfers.toLocationId} = ${s.locationId}
        and ${schema.stockTransfers.reason} = 'consolidation' and ${schema.stockTransfers.status} in ('requested', 'approved')`,
    )
    .for('update');
  for (const t of transfers) {
    if (t.status === 'approved') {
      const lines = await fx.tx
        .select()
        .from(schema.stockTransferItems)
        .where(sql`${schema.stockTransferItems.transferId} = ${t.id}`);
      await move(
        fx,
        lines.map((l) => ({
          skuId: l.skuId,
          locationId: t.fromLocationId,
          type: 'release',
          reserved: -l.qtyRequested,
          refType: 'transfer',
          refId: t.id,
          reason: `${t.transferNo} cancelled with ${s.shipmentNo}`,
        })),
      );
    }
    await fx.tx
      .update(schema.stockTransfers)
      .set({
        status: 'cancelled',
        notes: sql`concat_ws(E'\n', ${schema.stockTransfers.notes}, ${`Cancelled: ${s.shipmentNo} ${why}`}::text)`,
        updatedAt: sql`now()`,
      })
      .where(sql`${schema.stockTransfers.id} = ${t.id}`);
    await fx.audit({
      action: 'transfer.cancel',
      entityType: 'stock_transfer',
      entityId: t.id,
      before: { status: t.status },
      after: { status: 'cancelled', reason: `${s.shipmentNo} ${why}` },
    });
  }
}

/** Goods that already left came back to the location unsold (failed delivery, then cancelled). */
async function restock(fx: FxContext, s: ShipmentRow, items: ShipmentItemStock[], why: string) {
  await move(
    fx,
    items
      .filter((i) => i.openBoxResult !== 'rejected')
      .map((i) => ({
        skuId: i.skuId,
        locationId: s.locationId,
        type: 'return',
        onHand: i.quantity,
        refType: 'order',
        refId: s.orderId,
        reason: `${s.shipmentNo} ${why}`,
      })),
  );
}

export interface TransitionInput {
  to: ShipmentStatus;
  reason?: string | null;
  meta?: Record<string, unknown>;
  /** Optimistic lock: refuse if the shipment changed since the screen loaded it. */
  expectVersion?: number | null;
  /** The caller already checked a narrower rule (e.g. the pickup code); restrict who may act. */
  onlyAs?: readonly Who[];
  /** Send no customer notice for this move (counter sales pass through every step at once). */
  quiet?: boolean;
}

/**
 * THE way a shipment changes status (CLAUDE.md rule 8). Validates the edge for the shipment's
 * mode, checks the actor may take it, applies the stock side-effects, writes shipment_events and
 * an audit row, queues the customer notice and re-derives the order status — all in `fx.tx`.
 * The shipment and order must be locked (lockShipment).
 */
export async function transition(
  fx: FxContext,
  locked: { shipment: ShipmentRow; order: OrderRow },
  input: TransitionInput,
): Promise<ShipmentRow> {
  const { shipment: s, order } = locked;
  const from = s.status as ShipmentStatus;
  const mode = s.mode as FulfilmentMode;
  const to = input.to;
  if (input.expectVersion != null && input.expectVersion !== s.version)
    throw new DomainError('stale', 'this shipment changed meanwhile; reload and try again', 409);
  const allowed = allowedBy(mode, from, to);
  if (!allowed.length) throw new InvalidTransitionError(from, to, mode);
  const mine = rolesFor(fx.actor, s, order.userId);
  const ok = allowed.filter((w) => mine.has(w) && (!input.onlyAs || input.onlyAs.includes(w)));
  if (!ok.length) throw forbidden(`you cannot move this shipment to ${to}`);

  const items = await shipmentStock(fx, s.id);
  const committed = s.shippedAt != null || (mode === 'pickup' && s.deliveredAt != null);
  if (commitsStock(mode, to) && !committed) await commitStock(fx, s, items);
  if (to === 'cancelled' || to === 'expired') {
    if (committed) await restock(fx, s, items, to);
    else await releaseStock(fx, s, items, to);
  }
  // Courier return to origin: the parcel is back on the shelf (PLAN §D.3).
  if (to === 'rto_delivered' && committed) await restock(fx, s, items, 'rto');

  const now = fx.now;
  const set: Partial<typeof schema.shipments.$inferInsert> = {
    status: to,
    version: s.version + 1,
    updatedAt: now,
  };
  if (to === 'packing') set.packedAt = now;
  if (commitsStock(mode, to) && !committed) set.shippedAt = now;
  if (to === 'delivered') {
    set.deliveredAt = now;
    set.deliveredBy = fx.actor.kind === 'user' ? fx.actor.user.userId : null;
  }
  if (to === 'cancelled' || to === 'expired') set.cancelledAt = now;
  const [row] = await fx.tx
    .update(schema.shipments)
    .set(set)
    .where(sql`${schema.shipments.id} = ${s.id} and ${schema.shipments.version} = ${s.version}`)
    .returning();
  if (!row)
    throw new DomainError('stale', 'this shipment changed meanwhile; reload and try again', 409);

  // Live tracking ends with the drop (D-205): no position outlives out_for_delivery.
  if (from === 'out_for_delivery')
    await fx.tx
      .delete(schema.deliveryPositions)
      .where(sql`${schema.deliveryPositions.shipmentId} = ${s.id}`);

  const actorId = fx.actor.kind === 'user' ? fx.actor.user.userId : null;
  await fx.tx.insert(schema.shipmentEvents).values({
    shipmentId: s.id,
    fromStatus: from,
    toStatus: to,
    actorType: fx.actor.kind === 'user' ? 'user' : fx.actor.actorType,
    actorId,
    reason: input.reason ?? null,
    meta: { ...(input.meta ?? {}), as: ok[0] },
  });
  await fx.audit({
    action: 'shipment.transition',
    entityType: 'shipment',
    entityId: s.id,
    before: { status: from, version: s.version },
    after: { status: to, reason: input.reason ?? null, as: ok[0] },
  });
  if (!input.quiet) {
    await queueNotice(fx, order, row, `shipment.${to}`);
    // The pickup code goes out once the parcel is ready, never earlier (D-183). The sender
    // decrypts it at send time; it is never stored in clear.
    if (to === 'ready_for_pickup' && row.mode === 'pickup')
      await queueNotice(fx, order, row, 'pickup.code', {}, { always: true });
  }
  await refreshOrderStatus(fx, order);
  locked.shipment = row;
  return row;
}

const NOTICES = new Set([
  'shipment.ready_for_pickup',
  'shipment.out_for_delivery',
  'shipment.picked_up_by_courier',
  'shipment.ndr',
  'shipment.rto_initiated',
  'shipment.delivered',
  'shipment.delivery_failed',
  'shipment.rejected_at_door',
  'shipment.cancelled',
  'shipment.expired',
]);

/** Queue a customer notice on every channel they allow (outbox). Payloads never carry codes in clear. */
export async function queueNotice(
  fx: FxContext,
  order: OrderRow,
  s: Pick<ShipmentRow, 'id' | 'shipmentNo'>,
  templateKey: string,
  extra: Record<string, unknown> = {},
  opts: { always?: boolean } = {},
) {
  if (!opts.always && !NOTICES.has(templateKey)) return;
  await enqueueNotices(fx.tx, [
    {
      userId: order.userId,
      templateKey,
      payload: { orderNo: order.orderNo, shipmentId: s.id, shipmentNo: s.shipmentNo, ...extra },
      phone: (order.addressSnapshot as { phone?: string } | null)?.phone,
    },
  ]);
}

/**
 * Units of each order item that came back through returns (received or refunded), in order-item
 * units. Open-box rows are per shipment item: plain items count as is; a kit counts as returned
 * only as far as every one of its components came back.
 */
export async function returnedUnits(fx: FxContext, orderId: string): Promise<Map<string, number>> {
  const rows = (await fx.tx.execute(sql`
    select ri.order_item_id, ri.shipment_item_id, ri.sku_id, ri.quantity,
           oi.is_kit, oi.quantity as item_qty, oi.kit_components_snapshot
      from ${schema.returnItems} ri
      join ${schema.returns} r on r.id = ri.return_id
      join ${schema.orderItems} oi on oi.id = ri.order_item_id
     where r.order_id = ${orderId} and r.status in ('received', 'refunded')`)) as unknown as {
    order_item_id: string;
    shipment_item_id: string | null;
    sku_id: string;
    quantity: number;
    is_kit: boolean;
    kit_components_snapshot: { skuId: string; quantity: number; selected: boolean }[] | null;
  }[];
  const out = new Map<string, number>();
  const kitParts = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const q = Number(r.quantity);
    if (!r.shipment_item_id || !r.is_kit || !r.kit_components_snapshot) {
      out.set(r.order_item_id, (out.get(r.order_item_id) ?? 0) + q);
      continue;
    }
    const m = kitParts.get(r.order_item_id) ?? new Map<string, number>();
    m.set(r.sku_id, (m.get(r.sku_id) ?? 0) + q);
    kitParts.set(r.order_item_id, m);
  }
  for (const r of rows) {
    const parts = kitParts.get(r.order_item_id);
    if (!parts || !r.kit_components_snapshot) continue;
    const sel = r.kit_components_snapshot.filter((c) => c.selected);
    const kits = Math.min(...sel.map((c) => Math.floor((parts.get(c.skuId) ?? 0) / c.quantity)));
    out.set(r.order_item_id, (out.get(r.order_item_id) ?? 0) + (Number.isFinite(kits) ? kits : 0));
    kitParts.delete(r.order_item_id);
  }
  return out;
}

/** Re-derive and store the order status (PLAN §D.4); audited when it changes. */
export async function refreshOrderStatus(fx: FxContext, order: OrderRow): Promise<OrderStatus> {
  const ships = await fx.tx
    .select({ id: schema.shipments.id, status: schema.shipments.status })
    .from(schema.shipments)
    .where(sql`${schema.shipments.orderId} = ${order.id}`);
  const items = await fx.tx
    .select({
      id: schema.shipmentItems.id,
      shipmentId: schema.shipmentItems.shipmentId,
      orderItemId: schema.shipmentItems.orderItemId,
    })
    .from(schema.shipmentItems)
    .where(sql`${schema.shipmentItems.shipmentId} = any(${uuidArray(ships.map((s) => s.id))})`);
  const oi = await fx.tx
    .select({ id: schema.orderItems.id, quantity: schema.orderItems.quantity })
    .from(schema.orderItems)
    .where(sql`${schema.orderItems.orderId} = ${order.id}`);
  const qty = new Map(oi.map((o) => [o.id, o.quantity]));
  const returned = ships.some((s) => s.status === 'delivered')
    ? await returnedUnits(fx, order.id)
    : new Map<string, number>();
  const status = deriveOrderStatus(
    ships.map((s) => {
      const mine = [
        ...new Set(items.filter((i) => i.shipmentId === s.id).map((i) => i.orderItemId)),
      ];
      return {
        status: s.status as ShipmentStatus,
        fullyReturned:
          mine.length > 0 && mine.every((id) => (returned.get(id) ?? 0) >= (qty.get(id) ?? 0)),
      };
    }),
  );
  if (status !== order.status) {
    await fx.tx
      .update(schema.orders)
      .set({
        status,
        updatedAt: fx.now,
        ...(status === 'cancelled' ? { cancelledAt: fx.now } : {}),
      })
      .where(sql`${schema.orders.id} = ${order.id}`);
    await fx.audit({
      action: 'order.status',
      entityType: 'order',
      entityId: order.id,
      before: { status: order.status },
      after: { status },
    });
    order.status = status;
    if (status === 'delivered') await awardOrderPoints(fx.tx, order);
  }
  return status;
}
