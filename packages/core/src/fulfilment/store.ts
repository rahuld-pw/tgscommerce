import { serveTokenForShipment } from './queue';
import { rateLimit, schema, sql } from '@gk/db';
import { hashCode } from '../checkout/codes';
import { DomainError, forbidden, invalid, notFound } from '../errors';
import { isPositiveInt, readSetting } from '../settings';
import { addDaysIst, istMidnight, istParts } from '../time';
import { type FulfilmentActor, type FulfilmentDeps, fulfilmentTx, rolesFor } from './context';
import { lockShipment, transition } from './transition';
import {
  checkCode,
  type CodeMiss,
  consumeCode,
  liveCode,
  miss,
  PICKUP_PURPOSE,
  wrongCode,
} from './verify';

/**
 * Store panel actions (SPEC §9.1, PLAN §F Phase 6.1): packing, ready for pickup, pickup code
 * verification and handover, delivery agent assignment.
 */
type Opts = { now?: Date };

/** confirmed → packing. */
export async function startPacking(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; expectVersion?: number | null },
  opts: Opts = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      await transition(fx, locked, { to: 'packing', expectVersion: input.expectVersion });
      return { status: locked.shipment.status };
    },
    opts,
  );
}

/**
 * Packing done. Pickups become ready_for_pickup (the customer is told; the collect-by date is
 * today + pickup_expiry_days, end of day IST); courier shipments become ready_to_ship. Own
 * delivery shipments stay in packing until the agent leaves (dispatchDelivery).
 */
export async function markPacked(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; expectVersion?: number | null },
  opts: Opts = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      const s = locked.shipment;
      if (s.mode === 'own_delivery')
        throw invalid('hand own-delivery parcels to the agent with "Out for delivery"');
      const to = s.mode === 'pickup' ? 'ready_for_pickup' : 'ready_to_ship';
      await transition(fx, locked, { to, expectVersion: input.expectVersion });
      if (to === 'ready_for_pickup') {
        const days = await readSetting(fx.tx, 'pickup_expiry_days', 7, isPositiveInt);
        const today = istParts(fx.now).date;
        const collectBy = addDaysIst(today, days);
        await fx.tx
          .update(schema.shipments)
          .set({
            pickupExpiresAt: istMidnight(addDaysIst(collectBy, 1)),
            pickupWindow: {
              ...((s.pickupWindow as object | null) ?? {}),
              readyDate: today,
              collectBy,
            },
          })
          .where(sql`${schema.shipments.id} = ${s.id}`);
      }
      return { status: to };
    },
    opts,
  );
}

export interface PickupMatch {
  shipmentId: string;
  shipmentNo: string;
  orderNo: string;
  customerName: string | null;
  /** So the desk can tell who is collecting (D-202): the order's phone, else the account's. */
  customerPhone: string | null;
  customerEmail: string | null;
  items: { name: string; quantity: number; personalisation: string | null }[];
  /** Pay at store (D-134): what to collect before handing over; 0 when nothing is due. */
  collectPaise: number;
}

export type PickupVerifyResult = ({ ok: true } & PickupMatch) | CodeMiss;

/** Code-only lookups (no shipment chosen) are limited per staff member and store. */
const LOOKUP_LIMIT = 10;
const LOOKUP_WINDOW_S = 15 * 60;

/**
 * "Verify pickup": staff at the store enter or scan the code. With a shipment (QR scan, or an
 * order picked from the list) the code is checked against that shipment's code (5 tries →
 * 15-minute lock). With the code alone, it is looked up among the store's ready pickups by its
 * hash, rate-limited per staff member. Nothing changes on a match; handover is a second step.
 * Every attempt is logged. Wrong codes are reported (not thrown) so the attempt is kept.
 */
export async function verifyPickup(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: { locationId: string; code: string; shipmentRef?: string | null; ip?: string | null },
  opts: Opts = {},
): Promise<PickupVerifyResult> {
  const code = input.code.replace(/\D/g, '');
  const res = await fulfilmentTx(
    deps,
    actor,
    async (fx): Promise<PickupVerifyResult> => {
      const roles = rolesFor(fx.actor, { locationId: input.locationId, agentId: null }, '');
      if (!roles.has('staff') && !roles.has('admin'))
        throw forbidden('you do not work at this store');
      let shipmentId: string;
      if (input.shipmentRef) {
        const [s] = await fx.tx
          .select({ id: schema.shipments.id })
          .from(schema.shipments)
          .innerJoin(schema.orders, sql`${schema.orders.id} = ${schema.shipments.orderId}`)
          .where(
            sql`${schema.shipments.locationId} = ${input.locationId} and ${schema.shipments.mode} = 'pickup'
              and (${schema.shipments.shipmentNo} = ${input.shipmentRef} or ${schema.orders.orderNo} = ${input.shipmentRef})
              and ${schema.shipments.status} = 'ready_for_pickup'`,
          );
        if (!s)
          throw new DomainError('not_ready', 'no ready pickup with that number at this store', 404);
        shipmentId = s.id;
      } else {
        const rl = await rateLimit(
          fx.tx,
          `pickup-lookup:${input.locationId}:${actor.user.userId}`,
          LOOKUP_LIMIT,
          LOOKUP_WINDOW_S,
        );
        if (!rl.allowed)
          throw new DomainError(
            'rate_limited',
            'too many code lookups; scan the QR code or enter the order number',
            429,
            {
              retryAfter: rl.retryAfter,
            },
          );
        const hits = await fx.tx
          .select({ id: schema.shipments.id })
          .from(schema.verificationCodes)
          .innerJoin(
            schema.shipments,
            sql`${schema.shipments.id} = ${schema.verificationCodes.shipmentId}`,
          )
          .where(
            sql`${schema.verificationCodes.kind} = 'pickup_code' and ${schema.verificationCodes.consumedAt} is null
              and ${schema.verificationCodes.codeHash} = ${hashCode(deps.pepper, PICKUP_PURPOSE, code)}
              and ${schema.shipments.locationId} = ${input.locationId} and ${schema.shipments.status} = 'ready_for_pickup'`,
          );
        if (hits.length > 1)
          throw new DomainError(
            'ambiguous',
            'two orders share this code; enter the order number too',
            409,
          );
        if (!hits.length) {
          await fx.audit({
            action: 'pickup.lookup_miss',
            entityType: 'location',
            entityId: input.locationId,
            after: { ip: input.ip ?? null },
          });
          return {
            ok: false,
            attemptsLeft: Math.max(0, LOOKUP_LIMIT - rl.count),
            lockedUntil: null,
          };
        }
        shipmentId = hits[0]!.id;
      }
      const row = await liveCode(fx, shipmentId, 'pickup_code');
      if (!row) throw new DomainError('no_code', 'this pickup has no active code', 409);
      const outcome = await checkCode(fx, row, code, deps.pepper, input.ip ?? null);
      if (!outcome.ok) return miss(outcome);
      return { ok: true, ...(await pickupMatch(fx.tx, shipmentId)) };
    },
    opts,
  );
  return res;
}

async function pickupMatch(
  tx: Parameters<Parameters<FulfilmentDeps['db']['transaction']>[0]>[0],
  shipmentId: string,
): Promise<PickupMatch> {
  const rows = (await tx.execute(sql`
    select s.id, s.shipment_no, o.order_no, o.address_snapshot, p.full_name, p.phone, p.email,
           oi.product_name, oi.sku_title, oi.quantity, oi.personalisation,
           ${shipmentDue(sql`s.id`)} as collect_paise
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      left join ${schema.profiles} p on p.id = o.user_id
      join (select distinct order_item_id from ${schema.shipmentItems} where shipment_id = ${shipmentId}) si on true
      join ${schema.orderItems} oi on oi.id = si.order_item_id
     where s.id = ${shipmentId}
     order by oi.product_name`)) as unknown as {
    id: string;
    shipment_no: string;
    order_no: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
    address_snapshot: { name?: string; phone?: string } | null;
    product_name: string;
    sku_title: string;
    quantity: number;
    personalisation: string | null;
    collect_paise: number;
  }[];
  const first = rows[0];
  if (!first) throw notFound('shipment');
  return {
    shipmentId: first.id,
    shipmentNo: first.shipment_no,
    orderNo: first.order_no,
    customerName: first.full_name ?? first.address_snapshot?.name ?? null,
    customerPhone: first.address_snapshot?.phone ?? first.phone ?? null,
    customerEmail: first.email ?? null,
    items: rows.map((r) => ({
      name: `${r.product_name} (${r.sku_title})`,
      quantity: Number(r.quantity),
      personalisation: r.personalisation,
    })),
    collectPaise: Number(first.collect_paise),
  };
}

/**
 * SQL: what a pay-at-store shipment still owes (its lines + shipping share), else 0. Paid at the
 * desk (a `store` payment) or online through a payment link (D-156) both settle it.
 */
export function shipmentDue(shipmentId: ReturnType<typeof sql>) {
  return sql`(select case when o2.payment_mode = 'pay_at_store'
      and s2.status not in ('cancelled', 'expired', 'rto_delivered') and not exists (
        select 1 from ${schema.payments} pm where pm.order_id = o2.id and pm.provider = 'store'
           and pm.provider_order_id = s2.shipment_no and pm.status = 'captured')
      and not exists (
        select 1 from ${schema.paymentLinks} pl where pl.shipment_id = s2.id and pl.status = 'paid')
      then (select coalesce(sum(x.v), 0) from (
              select distinct oi2.id, oi2.line_total_paise + oi2.shipping_alloc_paise as v
                from ${schema.shipmentItems} si2 join ${schema.orderItems} oi2 on oi2.id = si2.order_item_id
               where si2.shipment_id = s2.id) x)
      else 0 end
      from ${schema.shipments} s2 join ${schema.orders} o2 on o2.id = s2.order_id
     where s2.id = ${shipmentId})::int`;
}

export const STORE_PAYMENT_METHODS = ['cash', 'upi'] as const;
export type StorePaymentMethod = (typeof STORE_PAYMENT_METHODS)[number];

/**
 * "Confirm handover": the code is checked again (it travels with the form) and consumed, the
 * shipment becomes delivered (stock committed, staff id and time recorded).
 */
export async function confirmPickupHandover(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: {
    shipmentId: string;
    code: string;
    ip?: string | null;
    /** Pay at store: how the customer paid (required when something is due). */
    payment?: { method: StorePaymentMethod; reference?: string | null } | null;
  },
  opts: Opts = {},
): Promise<{ ok: true; orderNo: string } | CodeMiss> {
  const code = input.code.replace(/\D/g, '');
  const res = await fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      const roles = rolesFor(fx.actor, locked.shipment, locked.order.userId);
      if (!roles.has('staff') && !roles.has('admin'))
        throw forbidden('you do not work at this store');
      if (locked.shipment.status !== 'ready_for_pickup')
        throw new DomainError('not_ready', 'this pickup is not ready for handover', 409);
      const row = await liveCode(fx, locked.shipment.id, 'pickup_code');
      if (!row) throw new DomainError('no_code', 'this pickup has no active code', 409);
      const outcome = await checkCode(fx, row, code, deps.pepper, input.ip ?? null);
      if (!outcome.ok) return miss(outcome);
      const [due] = (await fx.tx.execute(
        sql`select ${shipmentDue(sql`${locked.shipment.id}::uuid`)} as n`,
      )) as unknown as { n: number }[];
      const duePaise = Number(due?.n ?? 0);
      if (duePaise > 0) {
        const method = input.payment?.method;
        if (!method || !(STORE_PAYMENT_METHODS as readonly string[]).includes(method))
          throw new DomainError(
            'payment_required',
            'collect the payment (cash or UPI) before handing over',
            422,
            { collectPaise: duePaise },
          );
        const reference = input.payment?.reference?.trim().slice(0, 60) || null;
        if (method === 'upi' && !reference)
          throw new DomainError('payment_required', 'enter the UPI reference number', 422, {
            collectPaise: duePaise,
          });
        await fx.tx.insert(schema.payments).values({
          checkoutSessionId: locked.order.checkoutSessionId,
          orderId: locked.order.id,
          provider: 'store',
          providerOrderId: locked.shipment.shipmentNo,
          providerPaymentId: reference ? `store-upi-${reference}` : null,
          status: 'captured',
          amountPaise: duePaise,
          method,
          capturedAt: fx.now,
          raw: { collectedBy: actor.user.userId, locationId: locked.shipment.locationId },
        });
        await fx.audit({
          action: 'payment.collected_at_store',
          entityType: 'order',
          entityId: locked.order.id,
          after: {
            shipmentNo: locked.shipment.shipmentNo,
            amountPaise: duePaise,
            method,
            reference,
          },
        });
      }
      // Whatever was due is settled now: a payment link still open must not take money too.
      await fx.tx.execute(sql`
        update ${schema.paymentLinks} set status = 'cancelled', updated_at = now()
         where shipment_id = ${locked.shipment.id} and status = 'open'`);
      await consumeCode(fx, row);
      await serveTokenForShipment(fx.tx, locked.shipment.id, fx.now);
      await transition(fx, locked, {
        to: 'delivered',
        reason: 'picked up',
        meta: { handover: 'pickup' },
        onlyAs: ['staff', 'admin'],
      });
      return { ok: true as const, orderNo: locked.order.orderNo };
    },
    opts,
  );
  return res;
}

/** Throw the wrong-code error for a failed verification (after its attempt was committed). */
export function assertVerified<T extends { ok: true }>(
  r: T | CodeMiss,
  what: 'pickup code' | 'OTP',
): asserts r is T {
  if (!r.ok) throw wrongCode(r, what);
}

/**
 * Assign (or change) the delivery agent of an own-delivery shipment. Staff of the store or an
 * admin; the agent must hold the delivery_agent role at that store. Not while out for delivery.
 */
export async function assignAgent(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: { shipmentId: string; agentId: string | null },
  opts: Opts = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { shipment: s, order } = await lockShipment(fx, input.shipmentId);
      const roles = rolesFor(fx.actor, s, order.userId);
      if (!roles.has('staff') && !roles.has('admin'))
        throw forbidden('only staff of this store can assign agents');
      if (s.mode !== 'own_delivery') throw invalid('only own-delivery shipments have an agent');
      if (
        ![
          'awaiting_transfer',
          'awaiting_stock',
          'confirmed',
          'packing',
          'delivery_failed',
          'rescheduled',
        ].includes(s.status)
      )
        throw new DomainError(
          'conflict',
          `the agent cannot be changed while the shipment is ${s.status}`,
          409,
        );
      if (input.agentId) {
        const [g] = await fx.tx
          .select({ id: schema.userRoles.userId })
          .from(schema.userRoles)
          .where(
            sql`${schema.userRoles.userId} = ${input.agentId} and ${schema.userRoles.role} = 'delivery_agent' and ${schema.userRoles.locationId} = ${s.locationId}`,
          );
        if (!g) throw invalid('that person is not a delivery agent at this store');
      }
      await fx.tx
        .update(schema.shipments)
        .set({ agentId: input.agentId, version: s.version + 1, updatedAt: fx.now })
        .where(sql`${schema.shipments.id} = ${s.id}`);
      await fx.audit({
        action: 'shipment.assign_agent',
        entityType: 'shipment',
        entityId: s.id,
        before: { agentId: s.agentId },
        after: { agentId: input.agentId },
      });
    },
    opts,
  );
}
