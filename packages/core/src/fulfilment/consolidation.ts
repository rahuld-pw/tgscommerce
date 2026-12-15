import { schema, sql } from '@gk/db';
import type { InvTx } from '../inventory/ledger';
import { type FxContext, systemActor } from './context';
import { lockShipment, transition } from './transition';

/**
 * A ship-together transfer arrived at its hub (called from receiveTransfer, same transaction).
 * The received units are reserved at the hub for the order's shipment items that come from the
 * transfer's source; when every item of the shipment is held, it moves awaiting_transfer →
 * confirmed. A short receipt leaves the shipment waiting for an admin (DECISIONS D-067).
 */
export async function consolidationArrived(
  inv: InvTx,
  transfer: {
    id: string;
    transferNo: string;
    orderId: string | null;
    fromLocationId: string;
    toLocationId: string;
  },
  received: ReadonlyMap<string, number>,
): Promise<void> {
  if (!transfer.orderId) return;
  const tx = inv.tx;
  const [ship] = await tx
    .select({ id: schema.shipments.id, status: schema.shipments.status })
    .from(schema.shipments)
    .where(
      sql`${schema.shipments.orderId} = ${transfer.orderId} and ${schema.shipments.locationId} = ${transfer.toLocationId}
        and ${schema.shipments.status} = 'awaiting_transfer'`,
    );
  if (!ship) return; // cancelled meanwhile: the goods simply stay on hand at the hub
  const fx: FxContext = {
    tx,
    actor: systemActor('system'),
    now: new Date(),
    skus: new Set(),
    refunds: [],
    audit: (e) => inv.audit({ ...e, before: e.before ?? null, after: e.after ?? null }),
  };
  const locked = await lockShipment(fx, ship.id);
  const items = (await tx.execute(sql`
    select si.id, coalesce(si.component_sku_id, oi.sku_id) as sku_id, si.quantity, si.held_qty
      from ${schema.shipmentItems} si join ${schema.orderItems} oi on oi.id = si.order_item_id
     where si.shipment_id = ${ship.id} and si.source_location_id = ${transfer.fromLocationId}
       and si.held_qty < si.quantity
     order by si.id for update of si`)) as unknown as {
    id: string;
    sku_id: string;
    quantity: number;
    held_qty: number;
  }[];
  const left = new Map(received);
  const updates: { id: string; add: number; skuId: string }[] = [];
  for (const i of items) {
    const want = Number(i.quantity) - Number(i.held_qty);
    const take = Math.min(want, left.get(i.sku_id) ?? 0);
    if (take <= 0) continue;
    left.set(i.sku_id, (left.get(i.sku_id) ?? 0) - take);
    updates.push({ id: i.id, add: take, skuId: i.sku_id });
  }
  const bySku = new Map<string, number>();
  for (const u of updates) bySku.set(u.skuId, (bySku.get(u.skuId) ?? 0) + u.add);
  await inv.move(
    [...bySku].map(([skuId, qty]) => ({
      skuId,
      locationId: transfer.toLocationId,
      type: 'reservation' as const,
      reserved: qty,
      refType: 'order' as const,
      refId: transfer.orderId,
      reason: `${transfer.transferNo} for ${locked.shipment.shipmentNo}`,
    })),
  );
  for (const u of updates)
    await tx.execute(
      sql`update ${schema.shipmentItems} set held_qty = held_qty + ${u.add} where id = ${u.id}`,
    );
  const [{ short }] = (await tx.execute(sql`
    select count(*)::int as short from ${schema.shipmentItems}
     where shipment_id = ${ship.id} and held_qty < quantity`)) as unknown as [{ short: number }];
  const open = (await tx.execute(sql`
    select id from ${schema.stockTransfers}
     where order_id = ${transfer.orderId} and to_location_id = ${transfer.toLocationId} and reason = 'consolidation'
       and status in ('requested', 'approved', 'dispatched') and id <> ${transfer.id}`)) as unknown as {
    id: string;
  }[];
  if (Number(short) === 0) {
    await transition(fx, locked, {
      to: 'confirmed',
      reason: 'all items arrived',
      meta: { transferId: transfer.id },
    });
  } else if (!open.length) {
    await inv.audit({
      action: 'shipment.consolidation_short',
      entityType: 'shipment',
      entityId: ship.id,
      after: { transferNo: transfer.transferNo, itemsShort: Number(short) },
    });
  }
}
