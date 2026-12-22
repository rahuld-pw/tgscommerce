import { schema, sql } from '@gk/db';
import { DomainError, forbidden, invalid } from '../errors';
import { isPositiveInt, readSetting } from '../settings';
import { addDaysIst, istParts } from '../time';
import {
  type FulfilmentActor,
  type FulfilmentDeps,
  type FxContext,
  fulfilmentTx,
  rolesFor,
} from './context';
import { createReturn, type ReturnLine } from './returns';
import { lockShipment, queueNotice, shipmentStock, transition } from './transition';
import {
  checkCode,
  type CodeMiss,
  consumeCode,
  deliveryCodeFrom,
  issueDeliveryOtp,
  liveCode,
  miss,
} from './verify';

/**
 * Own delivery (SPEC §9.2–9.3, PLAN §D.2): out for delivery issues an OTP; the agent runs the
 * open-box checklist when the shipment has it, then enters the OTP with GPS and photos.
 */
type Opts = { now?: Date };

/** Resend throttle: at least 60 s apart, at most 5 sends per OTP (D-071). */
export const OTP_RESEND_GAP_S = 60;
export const OTP_MAX_SENDS = 5;

/** packing | rescheduled → out_for_delivery. Needs an assigned agent; issues a fresh OTP. */
export async function dispatchDelivery(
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
      if (s.mode !== 'own_delivery')
        throw invalid('only own-delivery shipments go out with an agent');
      if (!s.agentId) throw new DomainError('agent_required', 'assign a delivery agent first', 422);
      await transition(fx, locked, {
        to: 'out_for_delivery',
        expectVersion: input.expectVersion,
        meta: { agentId: s.agentId },
      });
      const ttl = await readSetting(fx.tx, 'delivery_otp_ttl_minutes', 240, isPositiveInt);
      await issueDeliveryOtp(fx, s.id, deps.pepper, ttl);
      // Open-box results start fresh on every attempt.
      await fx.tx
        .update(schema.shipmentItems)
        .set({ openBoxResult: 'pending', rejectReason: null, rejectPhotoKey: null })
        .where(sql`${schema.shipmentItems.shipmentId} = ${s.id}`);
      await queueNotice(fx, locked.order, s, 'delivery.otp', {}, { always: true });
      return { status: 'out_for_delivery' as const };
    },
    opts,
  );
}

/** Resend the OTP (same code) to the customer: the agent, store staff, admin or the customer. */
export async function resendDeliveryOtp(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  shipmentId: string,
  opts: Opts = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { shipment: s, order } = await lockShipment(fx, shipmentId);
      const roles = rolesFor(fx.actor, s, order.userId);
      if (!['agent', 'staff', 'admin', 'customer'].some((r) => roles.has(r as never)))
        throw forbidden('you cannot resend this OTP');
      if (s.status !== 'out_for_delivery')
        throw new DomainError('conflict', 'the shipment is not out for delivery', 409);
      const row = await liveCode(fx, s.id, 'delivery_otp');
      if (!row) throw new DomainError('no_code', 'this delivery has no active OTP', 409);
      if (row.sendCount >= OTP_MAX_SENDS)
        throw new DomainError(
          'rate_limited',
          'the OTP was sent too many times; call the customer',
          429,
        );
      const wait = row.lastSentAt
        ? Math.ceil(OTP_RESEND_GAP_S - (fx.now.getTime() - row.lastSentAt.getTime()) / 1000)
        : 0;
      if (wait > 0)
        throw new DomainError('rate_limited', `wait ${wait} s before sending the OTP again`, 429, {
          retryAfter: wait,
        });
      await fx.tx
        .update(schema.verificationCodes)
        .set({ sendCount: row.sendCount + 1, lastSentAt: fx.now, updatedAt: fx.now })
        .where(sql`${schema.verificationCodes.id} = ${row.id}`);
      await queueNotice(fx, order, s, 'delivery.otp', { resend: true }, { always: true });
      await fx.audit({
        action: 'delivery.otp_resend',
        entityType: 'shipment',
        entityId: s.id,
        after: { sendCount: row.sendCount + 1 },
      });
      return { sendsLeft: OTP_MAX_SENDS - row.sendCount - 1 };
    },
    opts,
  );
}

export interface OpenBoxResult {
  shipmentItemId: string;
  ok: boolean;
  reason?: string | null;
  photoKey?: string | null;
}

function assertAgent(
  fx: FxContext,
  s: { locationId: string; agentId: string | null },
  orderUserId: string,
  admin = false,
) {
  const roles = rolesFor(fx.actor, s, orderUserId);
  if (!roles.has('agent') && !(admin && roles.has('admin')))
    throw forbidden('only the assigned delivery agent can do this');
}

/**
 * Open-box checklist (SPEC §9.3): the customer marks each item OK or rejected (reason and photo
 * required for a rejection). Can be saved again until delivery is completed.
 */
export async function recordOpenBox(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; results: OpenBoxResult[] },
  opts: Opts = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const { shipment: s, order } = await lockShipment(fx, input.shipmentId);
      assertAgent(fx, s, order.userId);
      if (!s.openBox) throw invalid('this shipment is not open-box');
      if (s.status !== 'out_for_delivery')
        throw new DomainError('conflict', 'the shipment is not out for delivery', 409);
      const items = await shipmentStock(fx, s.id);
      const byId = new Map(input.results.map((r) => [r.shipmentItemId, r]));
      if (
        items.some((i) => !byId.has(i.id)) ||
        input.results.some((r) => !items.some((i) => i.id === r.shipmentItemId))
      )
        throw invalid('mark every item OK or rejected');
      for (const r of input.results)
        if (!r.ok && (!r.reason?.trim() || !r.photoKey))
          throw invalid('a rejected item needs a reason and a photo');
      for (const r of input.results)
        await fx.tx
          .update(schema.shipmentItems)
          .set({
            openBoxResult: r.ok ? 'ok' : 'rejected',
            rejectReason: r.ok ? null : r.reason!.trim(),
            rejectPhotoKey: r.ok ? null : r.photoKey!,
          })
          .where(sql`${schema.shipmentItems.id} = ${r.shipmentItemId}`);
      await fx.audit({
        action: 'delivery.open_box',
        entityType: 'shipment',
        entityId: s.id,
        after: {
          rejected: input.results
            .filter((r) => !r.ok)
            .map((r) => ({ id: r.shipmentItemId, reason: r.reason })),
        },
      });
      return { rejected: input.results.filter((r) => !r.ok).length, total: items.length };
    },
    opts,
  );
}

export interface DeliveryProofInput {
  lat?: number | null;
  lng?: number | null;
  photoKeys?: string[];
}

function validGps(p: DeliveryProofInput) {
  const ok = (v: number | null | undefined, max: number) =>
    v == null || (Number.isFinite(v) && Math.abs(v) <= max);
  if (!ok(p.lat, 90) || !ok(p.lng, 180)) throw invalid('invalid GPS position');
}

/**
 * The agent enters the customer's OTP. All items OK (or no open box) → delivered. Some rejected
 * → delivered with an open-box return for the rejected items and their refund. All rejected →
 * rejected_at_door with a full refund including delivery. A proof row records GPS and photos.
 * Wrong OTPs are reported (not thrown) so the attempt and any lock are kept.
 */
export async function completeDelivery(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; otp: string; ip?: string | null } & DeliveryProofInput,
  opts: Opts = {},
): Promise<{ ok: true; status: 'delivered' | 'rejected_at_door'; refundPaise: number } | CodeMiss> {
  validGps(input);
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      const { shipment: s, order } = locked;
      assertAgent(fx, s, order.userId);
      if (s.status !== 'out_for_delivery')
        throw new DomainError('conflict', 'the shipment is not out for delivery', 409);
      const items = await shipmentStock(fx, s.id);
      if (s.openBox && items.some((i) => i.openBoxResult === 'pending'))
        throw new DomainError('open_box_pending', 'finish the open-box checklist first', 422);
      const row = await liveCode(fx, s.id, 'delivery_otp');
      if (!row)
        throw new DomainError('no_code', 'this delivery has no active OTP; send a new one', 409);
      const outcome = await checkCode(
        fx,
        row,
        deliveryCodeFrom(input.otp, s.shipmentNo),
        deps.pepper,
        input.ip ?? null,
      );
      if (!outcome.ok) return miss(outcome);
      await consumeCode(fx, row);
      const rejected = items.filter((i) => i.openBoxResult === 'rejected');
      const all = rejected.length === items.length;
      await transition(fx, locked, {
        to: all ? 'rejected_at_door' : 'delivered',
        reason: all
          ? 'all items rejected at the door'
          : rejected.length
            ? 'delivered; some items rejected'
            : 'delivered',
        meta: { otp: true, rejected: rejected.length },
        onlyAs: ['agent'],
      });
      await fx.tx.insert(schema.deliveryProofs).values({
        shipmentId: s.id,
        agentId: fx.actor.kind === 'user' ? fx.actor.user.userId : null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        photoKeys: input.photoKeys ?? [],
        otpVerified: true,
      });
      let refundPaise = 0;
      if (rejected.length) {
        const reasons = await fx.tx
          .select({ id: schema.shipmentItems.id, reason: schema.shipmentItems.rejectReason })
          .from(schema.shipmentItems)
          .where(sql`${schema.shipmentItems.shipmentId} = ${s.id}`);
        const reasonOf = new Map(reasons.map((r) => [r.id, r.reason]));
        const lines: ReturnLine[] = rejected.map((i) => ({
          orderItemId: i.orderItemId,
          shipmentItemId: i.id,
          skuId: i.skuId,
          units: i.quantity,
          reason: reasonOf.get(i.id) ?? null,
        }));
        const r = await createReturn(fx, {
          order,
          shipmentId: s.id,
          source: 'open_box',
          status: 'approved',
          lines,
          refundShippingOf: all ? s.id : null,
          reason: all ? 'rejected at the door' : 'open-box rejection',
          refundNow: true,
          // COD: the customer only pays for what they keep, so nothing to refund (D-070).
          codCollected: false,
        });
        refundPaise = r.refundPaise;
      }
      return {
        ok: true as const,
        status: all ? ('rejected_at_door' as const) : ('delivered' as const),
        refundPaise,
      };
    },
    opts,
  );
}

/** The agent could not deliver (customer away, address wrong …): out_for_delivery → delivery_failed. */
export async function failDelivery(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; reason: string } & DeliveryProofInput,
  opts: Opts = {},
) {
  if (!input.reason?.trim()) throw invalid('say why the delivery failed');
  validGps(input);
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      await transition(fx, locked, {
        to: 'delivery_failed',
        reason: input.reason.trim(),
        meta: { lat: input.lat ?? null, lng: input.lng ?? null },
      });
      await fx.tx
        .update(schema.shipments)
        .set({ deliveryAttempts: locked.shipment.deliveryAttempts + 1 })
        .where(sql`${schema.shipments.id} = ${locked.shipment.id}`);
      if (input.photoKeys?.length)
        await fx.tx.insert(schema.deliveryProofs).values({
          shipmentId: locked.shipment.id,
          agentId: fx.actor.kind === 'user' ? fx.actor.user.userId : null,
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          photoKeys: input.photoKeys,
          otpVerified: false,
          fallbackReason: `failed: ${input.reason.trim()}`,
        });
      // Any live OTP dies with the attempt; the next dispatch issues a new one.
      const row = await liveCode(fx, locked.shipment.id, 'delivery_otp');
      if (row) await consumeCode(fx, row);
    },
    opts,
  );
}

/** delivery_failed → rescheduled for a date (today … +14 days, IST). */
export async function rescheduleDelivery(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; date: string; note?: string | null },
  opts: Opts = {},
) {
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const today = istParts(fx.now).date;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(input.date) ||
        input.date < today ||
        input.date > addDaysIst(today, 14)
      )
        throw invalid('choose a date within the next two weeks');
      const locked = await lockShipment(fx, input.shipmentId);
      await transition(fx, locked, {
        to: 'rescheduled',
        reason: input.note?.trim() || `rescheduled for ${input.date}`,
        meta: { date: input.date },
      });
      await fx.tx
        .update(schema.shipments)
        .set({ rescheduledFor: input.date })
        .where(sql`${schema.shipments.id} = ${locked.shipment.id}`);
    },
    opts,
  );
}

/**
 * Admin fallback ("customer unreachable" but the parcel was left with them): delivered without
 * an OTP. Needs a reason and at least one photo; audit-logged (SPEC §9.2). Open-box results are
 * ignored: everything counts as accepted.
 */
export async function adminDeliveryFallback(
  deps: FulfilmentDeps,
  actor: FulfilmentActor & { kind: 'user' },
  input: { shipmentId: string; reason: string; photoKeys: string[] },
  opts: Opts = {},
) {
  if (!input.reason?.trim()) throw invalid('a reason is required');
  if (!input.photoKeys?.length) throw invalid('a photo is required');
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      await transition(fx, locked, {
        to: 'delivered',
        reason: `fallback: ${input.reason.trim()}`,
        meta: { fallback: true },
        onlyAs: ['admin'],
      });
      await fx.tx.insert(schema.deliveryProofs).values({
        shipmentId: locked.shipment.id,
        agentId: locked.shipment.agentId,
        photoKeys: input.photoKeys,
        otpVerified: false,
        fallbackReason: input.reason.trim(),
        fallbackAuthorizedBy: actor.user.userId,
      });
      const row = await liveCode(fx, locked.shipment.id, 'delivery_otp');
      if (row) await consumeCode(fx, row);
      await fx.audit({
        action: 'delivery.fallback',
        entityType: 'shipment',
        entityId: locked.shipment.id,
        after: { reason: input.reason.trim(), photos: input.photoKeys.length },
      });
    },
    opts,
  );
}
