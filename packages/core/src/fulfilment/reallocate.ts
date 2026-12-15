import { schema, sql } from '@gk/db';
import { resolveAvailability } from '../availability';
import { nextInvoiceNo } from '../checkout/numbers';
import { DomainError, forbidden, invalid } from '../errors';
import { applyMoves, type Move } from '../inventory/ledger';
import { addDaysIst, istParts } from '../time';
import {
  type FulfilmentActor,
  type FulfilmentDeps,
  fulfilmentTx,
  ledgerActor,
  rolesFor,
} from './context';
import { lockShipment, shipmentStock } from './transition';

/**
 * Admin allocation override before packing (SPEC §8.3, PLAN §F Phase 6.5): move a confirmed
 * delivery shipment to another location that can deliver everything in it to the order's
 * pincode (checked with resolveAvailability). The hold moves with it, the old invoice is voided
 * and a new one issued in the new seller's series; the customer's price does not change
 * (DECISIONS D-072).
 */
export async function reallocateShipment(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: { shipmentId: string; locationId: string; reason: string },
  opts: { now?: Date } = {},
) {
  if (!input.reason?.trim()) throw invalid('give a reason');
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { shipment: s, order } = await lockShipment(fx, input.shipmentId);
      if (!rolesFor(fx.actor, s, order.userId).has('admin'))
        throw forbidden('only an admin can change the allocation');
      if (s.status !== 'confirmed' || s.shippedAt)
        throw new DomainError(
          'conflict',
          'only confirmed shipments that are not packed yet can move',
          409,
        );
      if (s.mode === 'pickup')
        throw invalid('pickup shipments stay at the store the customer chose');
      if (input.locationId === s.locationId)
        throw invalid('the shipment is already at that location');
      if (!order.pincode) throw invalid('the order has no delivery pincode');

      const lines = (await fx.tx.execute(sql`
        select distinct oi.id, oi.sku_id, oi.quantity, oi.kit_components_snapshot
          from ${schema.shipmentItems} si join ${schema.orderItems} oi on oi.id = si.order_item_id
         where si.shipment_id = ${s.id}`)) as unknown as {
        id: string;
        sku_id: string;
        quantity: number;
        kit_components_snapshot: { skuId: string; selected: boolean }[] | null;
      }[];
      const avail = await resolveAvailability(
        fx.tx,
        lines.map((l) => ({
          skuId: l.sku_id,
          quantity: Number(l.quantity),
          deselectedComponentIds: (l.kit_components_snapshot ?? [])
            .filter((c) => !c.selected)
            .map((c) => c.skuId),
        })),
        order.pincode,
        { fresh: true, now: fx.now },
      );
      const options = avail.items.map((it) =>
        it.deliveryOptions.find((o) => o.locationId === input.locationId),
      );
      if (options.some((o, i) => !o || o.available < avail.items[i]!.quantity))
        throw new DomainError(
          'not_available',
          'that location cannot deliver everything in this shipment',
          422,
        );
      const modes = new Set(options.map((o) => o!.mode));
      if (modes.size > 1)
        throw new DomainError(
          'not_available',
          'that location would need two delivery modes; split the order instead',
          422,
        );
      const opt = options[0]!;

      const items = await shipmentStock(fx, s.id);
      const moves: Move[] = [];
      for (const i of items) {
        if (i.heldQty > 0)
          moves.push({
            skuId: i.skuId,
            locationId: s.locationId,
            type: 'release',
            reserved: -i.heldQty,
            refType: 'order',
            refId: order.id,
            reason: `${s.shipmentNo} moved`,
          });
        moves.push({
          skuId: i.skuId,
          locationId: input.locationId,
          type: 'reservation',
          reserved: i.quantity,
          refType: 'order',
          refId: order.id,
          reason: `${s.shipmentNo} moved here`,
        });
      }
      await applyMoves(fx.tx, moves, ledgerActor(fx.actor));
      for (const m of moves) fx.skus.add(m.skuId);
      await fx.tx.execute(sql`
        update ${schema.shipmentItems} set held_qty = quantity, source_location_id = ${input.locationId}
         where shipment_id = ${s.id}`);
      const today = istParts(fx.now).date;
      await fx.tx
        .update(schema.shipments)
        .set({
          locationId: input.locationId,
          mode: opt.mode,
          agentId: null,
          openBox: opt.mode === 'own_delivery' ? s.openBox : false,
          etaMinDate: addDaysIst(today, opt.etaMinDays),
          etaMaxDate: addDaysIst(today, opt.etaMaxDays),
          version: s.version + 1,
          updatedAt: fx.now,
        })
        .where(sql`${schema.shipments.id} = ${s.id}`);
      await fx.tx.execute(sql`
        update ${schema.orderItems} set fulfilment_mode = ${opt.mode}
         where id in (select order_item_id from ${schema.shipmentItems} where shipment_id = ${s.id})`);

      const [inv] = await fx.tx
        .select()
        .from(schema.invoices)
        .where(sql`${schema.invoices.shipmentId} = ${s.id} and ${schema.invoices.voidedAt} is null`)
        .for('update');
      const [loc] = await fx.tx
        .select({
          id: schema.locations.id,
          code: schema.locations.code,
          gstin: schema.locations.gstin,
        })
        .from(schema.locations)
        .where(sql`${schema.locations.id} = ${input.locationId}`);
      if (inv && loc) {
        await fx.tx
          .update(schema.invoices)
          .set({ voidedAt: fx.now, voidReason: `reallocated: ${input.reason.trim()}` })
          .where(sql`${schema.invoices.id} = ${inv.id}`);
        await fx.tx.insert(schema.invoices).values({
          invoiceNo: await nextInvoiceNo(fx.tx, loc, fx.now),
          shipmentId: s.id,
          sellerLocationId: loc.id,
          sellerGstin: loc.gstin,
          buyerSnapshot: inv.buyerSnapshot,
          placeOfSupplyState: inv.placeOfSupplyState,
          totals: inv.totals,
          issuedAt: fx.now,
        });
      }
      await fx.tx.insert(schema.shipmentEvents).values({
        shipmentId: s.id,
        fromStatus: s.status,
        toStatus: s.status,
        actorType: 'user',
        actorId: actor.user.userId,
        reason: `reallocated: ${input.reason.trim()}`,
        meta: { from: s.locationId, to: input.locationId, mode: opt.mode },
      });
      await fx.audit({
        action: 'shipment.reallocate',
        entityType: 'shipment',
        entityId: s.id,
        before: { locationId: s.locationId, mode: s.mode, invoiceNo: inv?.invoiceNo ?? null },
        after: { locationId: input.locationId, mode: opt.mode, reason: input.reason.trim() },
      });
      return { mode: opt.mode };
    },
    opts,
  );
}
