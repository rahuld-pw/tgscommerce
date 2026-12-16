import { isAdmin } from '@gk/auth/roles';
import { schema, sql } from '@gk/db';
import { DomainError, invalid, notFound } from '../errors';
import {
  type FulfilmentActor,
  type FulfilmentDeps,
  type FxContext,
  fulfilmentTx,
  rolesFor,
  systemActor,
} from './context';
import { allowedBy, type FulfilmentMode, type ShipmentStatus } from './machine';
import { cancelCourierBooking } from './courier';
import { createReturn, type ReturnLine } from './returns';
import {
  lockShipment,
  type OrderRow,
  queueNotice,
  type ShipmentRow,
  shipmentStock,
  transition,
} from './transition';

/**
 * Cancellations (SPEC §8.3): before packing the customer or an admin may cancel; later only an
 * admin. Stock is released (or booked back if it had left), and the shipment's lines and
 * delivery charge are refunded through a `cancellation` return (DECISIONS D-070).
 */
type Opts = { now?: Date };

async function cancelLocked(
  fx: FxContext,
  locked: { shipment: ShipmentRow; order: OrderRow },
  reason: string,
  to: 'cancelled' | 'expired',
) {
  const s = locked.shipment;
  const wasOut = s.shippedAt != null;
  const items = await shipmentStock(fx, s.id);
  await transition(fx, locked, { to, reason });
  // Codes die with the shipment.
  await fx.tx
    .update(schema.verificationCodes)
    .set({ consumedAt: fx.now, updatedAt: fx.now })
    .where(
      sql`${schema.verificationCodes.shipmentId} = ${s.id} and ${schema.verificationCodes.consumedAt} is null`,
    );
  const lines: ReturnLine[] = items.map((i) => ({
    orderItemId: i.orderItemId,
    shipmentItemId: i.id,
    skuId: i.skuId,
    units: i.quantity,
  }));
  if (!lines.length) return 0;
  const r = await createReturn(fx, {
    order: locked.order,
    shipmentId: s.id,
    source: to === 'expired' ? 'pickup_expiry' : 'cancellation',
    status: 'received',
    lines,
    refundShippingOf: s.id,
    reason,
    refundNow: true,
    // COD: nothing was collected for a shipment that never reached the customer.
    codCollected: false,
  });
  if (wasOut)
    await fx.audit({
      action: 'shipment.restocked',
      entityType: 'shipment',
      entityId: s.id,
      after: { reason },
    });
  return r.refundPaise;
}

export function cancellableBy(mode: FulfilmentMode, status: ShipmentStatus) {
  return allowedBy(mode, status, 'cancelled');
}

/** Cancel one shipment. Customers: own orders, before packing. Admins: anything still cancellable. */
export async function cancelShipment(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; reason: string },
  opts: Opts = {},
) {
  if (!input.reason?.trim()) throw invalid('give a reason for the cancellation');
  // A booked courier parcel is cancelled at the provider first (after the permission check).
  const booked = await fulfilmentTx(deps, actor, async (fx) => {
    const { shipment: s, order } = await lockShipment(fx, input.shipmentId);
    const roles = rolesFor(fx.actor, s, order.userId);
    const can = cancellableBy(s.mode as FulfilmentMode, s.status as ShipmentStatus).some((w) =>
      roles.has(w),
    );
    return can && s.awb ? s : null;
  });
  if (booked) await cancelCourierBooking(deps, booked);
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      const refundPaise = await cancelLocked(fx, locked, input.reason.trim(), 'cancelled');
      await fx.tx
        .update(schema.orders)
        .set({ cancelReason: input.reason.trim() })
        .where(
          sql`${schema.orders.id} = ${locked.order.id} and ${schema.orders.status} = 'cancelled'`,
        );
      return { refundPaise, orderStatus: locked.order.status };
    },
    opts,
  );
}

/**
 * Customer "Cancel order": cancels every shipment the customer may still cancel. Refuses if
 * none can be (already packing/shipped) so the customer is told to contact support.
 */
export async function cancelOrder(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: { orderNo: string; reason: string },
  opts: Opts = {},
) {
  if (!input.reason?.trim()) throw invalid('give a reason for the cancellation');
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const [order] = await fx.tx
        .select()
        .from(schema.orders)
        .where(sql`${schema.orders.orderNo} = ${input.orderNo}`);
      if (!order || (order.userId !== actor.user.userId && !isAdmin(actor.user)))
        throw notFound('order');
      const ships = await fx.tx
        .select({ id: schema.shipments.id })
        .from(schema.shipments)
        .where(sql`${schema.shipments.orderId} = ${order.id}`)
        .orderBy(schema.shipments.shipmentNo);
      let refundPaise = 0;
      let cancelled = 0;
      for (const { id } of ships) {
        const locked = await lockShipment(fx, id);
        const roles = rolesFor(fx.actor, locked.shipment, locked.order.userId);
        const can = cancellableBy(
          locked.shipment.mode as FulfilmentMode,
          locked.shipment.status as ShipmentStatus,
        ).some((w) => roles.has(w));
        if (!can) continue;
        refundPaise += await cancelLocked(fx, locked, input.reason.trim(), 'cancelled');
        cancelled += 1;
      }
      if (!cancelled)
        throw new DomainError(
          'not_cancellable',
          'this order is already being packed or shipped; contact support',
          409,
        );
      await fx.tx
        .update(schema.orders)
        .set({ cancelReason: input.reason.trim() })
        .where(sql`${schema.orders.id} = ${order.id}`);
      return { cancelled, refundPaise };
    },
    opts,
  );
}

/**
 * Job `pickup-expiry` (SPEC §9.1): a day before the collect-by time the customer gets a
 * reminder (once); after it, uncollected pickups expire, the stock is released and the
 * shipment refunded in full (DECISIONS D-060, D-074). Each shipment is its own transaction.
 */
export async function expirePickups(
  deps: FulfilmentDeps,
  opts: { now?: Date; limit?: number } = {},
): Promise<{ reminded: number; expired: number; failed: number }> {
  const now = opts.now ?? new Date();
  const actor = systemActor('job');
  const soon = (await deps.db.execute(sql`
    select s.id from ${schema.shipments} s
     where s.status = 'ready_for_pickup' and s.pickup_expires_at > ${now.toISOString()}::timestamptz
       and s.pickup_expires_at <= ${new Date(now.getTime() + 24 * 3_600_000).toISOString()}::timestamptz
       and not exists (select 1 from ${schema.notifications} n
                        where n.template_key = 'pickup.reminder' and n.payload->>'shipmentId' = s.id::text)
     limit ${opts.limit ?? 200}`)) as unknown as { id: string }[];
  let reminded = 0;
  for (const { id } of soon) {
    await fulfilmentTx(
      deps,
      actor,
      async (fx) => {
        const { shipment, order } = await lockShipment(fx, id);
        if (shipment.status !== 'ready_for_pickup') return;
        await queueNotice(
          fx,
          order,
          shipment,
          'pickup.reminder',
          {
            collectBy: (shipment.pickupWindow as { collectBy?: string } | null)?.collectBy ?? null,
          },
          { always: true },
        );
        reminded += 1;
      },
      { now },
    );
  }
  const due = (await deps.db.execute(sql`
    select id from ${schema.shipments}
     where status = 'ready_for_pickup' and pickup_expires_at <= ${now.toISOString()}::timestamptz
     order by pickup_expires_at limit ${opts.limit ?? 200}`)) as unknown as { id: string }[];
  let expired = 0;
  let failed = 0;
  for (const { id } of due) {
    // One bad shipment must not stop the rest; it is retried on the next run.
    await fulfilmentTx(
      deps,
      actor,
      async (fx) => {
        const locked = await lockShipment(fx, id);
        if (
          locked.shipment.status !== 'ready_for_pickup' ||
          !locked.shipment.pickupExpiresAt ||
          locked.shipment.pickupExpiresAt > now
        )
          return;
        await cancelLocked(fx, locked, 'not collected in time', 'expired');
        expired += 1;
      },
      { now },
    ).catch(() => {
      failed += 1;
    });
  }
  return { reminded, expired, failed };
}
