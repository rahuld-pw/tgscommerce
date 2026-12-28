import { schema, sql } from '@gk/db';
import type {
  Booking,
  CourierRate,
  CourierStatus,
  CreateShipmentInput,
  ParcelItem,
  ShippingProvider,
  TrackingEvent,
} from '@gk/shipping';
import type { AddressSnapshot } from '../checkout/order';
import { DomainError, forbidden, invalid, notFound } from '../errors';
import { isPositiveInt, readSetting } from '../settings';
import { istParts } from '../time';
import {
  type FulfilmentActor,
  type FulfilmentDeps,
  type FxContext,
  fulfilmentTx,
  rolesFor,
  systemActor,
} from './context';
import { allowedBy, type ShipmentStatus, TERMINAL, TRANSITIONS } from './machine';
import { createReturn } from './returns';
import {
  lockShipment,
  queueNotice,
  type OrderRow,
  type ShipmentRow,
  shipmentStock,
  transition,
} from './transition';
import { issueDeliveryOtp } from './verify';

/**
 * Courier fulfilment (SPEC §9.4, PLAN §F Phase 7): booking an AWB with a provider (or typing a
 * manual one), the courier collecting the parcel, tracking updates from webhooks and polling,
 * NDR decisions and return to origin. Provider calls never run inside a DB transaction: the
 * shipment is claimed first, the provider called, then the result saved (DECISIONS D-079).
 */
type Opts = { now?: Date };
type Locked = { shipment: ShipmentRow; order: OrderRow };

/** A booking claim older than this is treated as abandoned (the request died mid-call). */
const BOOKING_CLAIM_MS = 5 * 60_000;
/** Parcel defaults when SKUs carry no weight / size (D-079). */
const DEFAULT_WEIGHT_G = 500;
const DEFAULT_DIMS_CM = { l: 30, b: 25, h: 10 };

function registry(deps: FulfilmentDeps) {
  if (!deps.shipping) throw new DomainError('couriers_unavailable', 'couriers are not set up', 503);
  return deps.shipping;
}

export function providerFor(deps: FulfilmentDeps, name: string | null): ShippingProvider {
  const p = name ? registry(deps).get(name) : undefined;
  if (!p) throw new DomainError('unknown_provider', `courier provider ${name} is not set up`, 400);
  return p;
}

export function bookingOf(s: ShipmentRow): Booking {
  if (!s.awb || !s.provider) throw invalid('this shipment has no AWB yet');
  return {
    provider: s.provider,
    providerOrderId: s.providerOrderId,
    providerShipmentId: s.providerShipmentId,
    awb: s.awb,
    courierName: s.courierName,
    trackingUrl: s.trackingUrl,
  };
}

function courierError(e: unknown, what: string): DomainError {
  const msg = e instanceof Error ? e.message : String(e);
  return new DomainError('courier_error', `the courier could not ${what}: ${msg}`, 502);
}

/** May this person take a courier edge (staff/admin; the system for jobs and webhooks)? */
function assertMay(fx: FxContext, locked: Locked, from: ShipmentStatus, to: ShipmentStatus) {
  const mine = rolesFor(fx.actor, locked.shipment, locked.order.userId);
  if (!allowedBy('courier', from, to).some((w) => mine.has(w)))
    throw forbidden(`you cannot move this shipment to ${to}`);
}

// ---------------------------------------------------------------- parcel

interface Parcel {
  from: CreateShipmentInput['from'];
  to: CreateShipmentInput['to'];
  pickupRef: string | null;
  items: ParcelItem[];
  totalPaise: number;
  weightG: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
}

async function parcelOf(fx: FxContext, locked: Locked): Promise<Parcel> {
  const s = locked.shipment;
  const [loc] = await fx.tx
    .select()
    .from(schema.locations)
    .where(sql`${schema.locations.id} = ${s.locationId}`);
  if (!loc) throw notFound('location');
  const addr = locked.order.addressSnapshot as AddressSnapshot | null;
  if (!addr) throw invalid('this order has no delivery address');
  const lines = (await fx.tx.execute(sql`
    select distinct oi.id, oi.product_name, oi.sku_title, oi.quantity, oi.line_total_paise,
           oi.shipping_alloc_paise, oi.hsn_code, sk.sku_code
      from ${schema.shipmentItems} si
      join ${schema.orderItems} oi on oi.id = si.order_item_id
      join ${schema.skus} sk on sk.id = oi.sku_id
     where si.shipment_id = ${s.id}
     order by oi.id`)) as unknown as {
    product_name: string;
    sku_title: string;
    quantity: number;
    line_total_paise: number;
    shipping_alloc_paise: number;
    hsn_code: string;
    sku_code: string;
  }[];
  const [dims] = (await fx.tx.execute(sql`
    select coalesce(sum(sk.weight_g * si.quantity), 0)::int as weight,
           coalesce(max(sk.length_mm), 0)::int as l, coalesce(max(sk.width_mm), 0)::int as b,
           coalesce(sum(sk.height_mm * si.quantity), 0)::int as h
      from ${schema.shipmentItems} si
      join ${schema.orderItems} oi on oi.id = si.order_item_id
      join ${schema.skus} sk on sk.id = coalesce(si.component_sku_id, oi.sku_id)
     where si.shipment_id = ${s.id}`)) as unknown as {
    weight: number;
    l: number;
    b: number;
    h: number;
  }[];
  const cm = (mm: number, dflt: number) => (mm > 0 ? Math.max(1, Math.ceil(mm / 10)) : dflt);
  const goods = lines.reduce((a, l) => a + Number(l.line_total_paise), 0);
  const fee = lines.reduce((a, l) => a + Number(l.shipping_alloc_paise), 0);
  return {
    from: {
      name: loc.legalName ?? loc.name,
      phone: loc.phone ?? '',
      line1: loc.addressLine,
      city: loc.city,
      state: loc.state,
      pincode: loc.pincode,
    },
    to: {
      name: addr.name,
      phone: addr.phone,
      line1: addr.line1,
      line2: [addr.line2, addr.landmark].filter(Boolean).join(', ') || null,
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
    },
    pickupRef: loc.courierPickupRef,
    items: lines.map((l) => ({
      name: `${l.product_name} ${l.sku_title}`.trim(),
      sku: l.sku_code,
      units: Number(l.quantity),
      unitPricePaise: Math.round(Number(l.line_total_paise) / Number(l.quantity)),
      hsn: l.hsn_code,
    })),
    totalPaise: goods + fee,
    weightG: Number(dims?.weight) > 0 ? Number(dims!.weight) : DEFAULT_WEIGHT_G,
    lengthCm: cm(Number(dims?.l), DEFAULT_DIMS_CM.l),
    breadthCm: cm(Number(dims?.b), DEFAULT_DIMS_CM.b),
    heightCm: cm(Number(dims?.h), DEFAULT_DIMS_CM.h),
  };
}

// ---------------------------------------------------------------- options and booking

export interface CourierOptions {
  providers: { name: string; label: string; books: boolean; default: boolean }[];
  /** Rates from the chosen provider for this parcel (empty for manual / when it failed). */
  rates: CourierRate[];
  ratesError: string | null;
  weightG: number;
}

/** What staff can pick when booking: providers, and the chosen provider's courier rates. */
export async function courierOptions(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; provider?: string | null },
): Promise<CourierOptions> {
  const reg = registry(deps);
  const parcel = await fulfilmentTx(deps, actor, async (fx) => {
    const locked = await lockShipment(fx, input.shipmentId);
    if (locked.shipment.mode !== 'courier') throw invalid('this is not a courier shipment');
    assertMay(fx, locked, 'ready_to_ship', 'awb_assigned');
    return parcelOf(fx, locked);
  });
  const p = input.provider ? providerFor(deps, input.provider) : reg.default;
  let rates: CourierRate[] = [];
  let ratesError: string | null = null;
  if (p.books)
    try {
      rates = await p.getRates({
        fromPincode: parcel.from.pincode,
        toPincode: parcel.to.pincode,
        weightG: parcel.weightG,
        cod: false,
      });
    } catch (e) {
      ratesError = e instanceof Error ? e.message : String(e);
    }
  return {
    providers: reg.list.map((x) => ({
      name: x.name,
      label: x.label,
      books: x.books,
      default: x === reg.default,
    })),
    rates,
    ratesError,
    weightG: parcel.weightG,
  };
}

export interface BookCourierInput {
  shipmentId: string;
  provider: string;
  courierId?: string | null;
  /** Manual provider: the AWB and courier staff booked elsewhere. */
  manual?: { awb: string; courierName: string; trackingUrl?: string | null };
  expectVersion?: number | null;
}

export interface BookCourierResult {
  awb: string;
  courierName: string | null;
  pickupScheduledFor: string | null;
  /** Non-fatal follow-up problem (pickup request failed): staff can retry from the panel. */
  warning: string | null;
}

/**
 * ready_to_ship → awb_assigned. Claims the shipment (courier_booking_at), books with the
 * provider using the shipment number as reference, saves the AWB through the state machine and
 * asks for a pickup. A failed booking releases the claim; a shipment cancelled meanwhile has its
 * fresh booking cancelled at the provider.
 */
export async function bookCourier(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: BookCourierInput,
  opts: Opts = {},
): Promise<BookCourierResult> {
  const provider = providerFor(deps, input.provider);
  if (!provider.books) {
    const m = input.manual;
    if (!m?.awb?.trim() || !m.courierName?.trim())
      throw invalid('enter the AWB number and the courier name');
    if (!/^[A-Za-z0-9-]{6,40}$/.test(m.awb.trim()))
      throw invalid('the AWB should be 6–40 letters or digits');
    if (m.trackingUrl && !/^https:\/\//.test(m.trackingUrl.trim()))
      throw invalid('the tracking link must start with https://');
  }
  const now = opts.now ?? new Date();

  const prepared = await fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      const s = locked.shipment;
      if (s.mode !== 'courier') throw invalid('this is not a courier shipment');
      if (input.expectVersion != null && input.expectVersion !== s.version)
        throw new DomainError(
          'stale',
          'this shipment changed meanwhile; reload and try again',
          409,
        );
      if (s.status !== 'ready_to_ship' || s.awb)
        throw new DomainError('not_bookable', 'this shipment is not waiting for a courier', 409);
      assertMay(fx, locked, 'ready_to_ship', 'awb_assigned');
      if (s.courierBookingAt && now.getTime() - s.courierBookingAt.getTime() < BOOKING_CLAIM_MS)
        throw new DomainError('booking_in_progress', 'a booking is already in progress', 409);
      await fx.tx
        .update(schema.shipments)
        .set({ courierBookingAt: now })
        .where(sql`${schema.shipments.id} = ${s.id}`);
      const parcel = await parcelOf(fx, locked);
      const cod = locked.order.paymentMode === 'cod';
      const req: CreateShipmentInput = {
        reference: s.shipmentNo,
        orderDate: locked.order.placedAt ?? locked.order.createdAt,
        pickupRef: parcel.pickupRef,
        from: parcel.from,
        to: parcel.to,
        items: parcel.items,
        paymentMode: cod ? 'cod' : 'prepaid',
        codAmountPaise: cod ? parcel.totalPaise : 0,
        totalPaise: parcel.totalPaise,
        weightG: parcel.weightG,
        lengthCm: parcel.lengthCm,
        breadthCm: parcel.breadthCm,
        heightCm: parcel.heightCm,
        courierId: input.courierId ?? null,
        manual: input.manual
          ? {
              awb: input.manual.awb.trim(),
              courierName: input.manual.courierName.trim(),
              trackingUrl: input.manual.trackingUrl?.trim() || null,
            }
          : undefined,
      };
      return { req, pickupRef: parcel.pickupRef };
    },
    { now },
  );

  let booking: Booking;
  try {
    booking = await provider.createShipment(prepared.req);
  } catch (e) {
    await deps.db
      .update(schema.shipments)
      .set({ courierBookingAt: null })
      .where(sql`${schema.shipments.id} = ${input.shipmentId}`);
    throw courierError(e, 'book this shipment');
  }

  try {
    await fulfilmentTx(
      deps,
      actor,
      async (fx) => {
        const locked = await lockShipment(fx, input.shipmentId);
        const s = locked.shipment;
        if (s.status !== 'ready_to_ship' || s.awb)
          throw new DomainError('not_bookable', 'this shipment changed during booking', 409);
        await fx.tx
          .update(schema.shipments)
          .set({
            provider: booking.provider,
            providerOrderId: booking.providerOrderId,
            providerShipmentId: booking.providerShipmentId,
            awb: booking.awb,
            courierName: booking.courierName,
            trackingUrl: booking.trackingUrl,
            courierBookingAt: null,
          })
          .where(sql`${schema.shipments.id} = ${s.id}`);
        locked.shipment = { ...s, ...booking, courierBookingAt: null };
        await transition(fx, locked, {
          to: 'awb_assigned',
          meta: { provider: booking.provider, awb: booking.awb, courier: booking.courierName },
        });
      },
      { now },
    );
  } catch (e) {
    // Do not leave a live booking behind for a shipment we could not update.
    if (provider.books) await provider.cancel(booking).catch(() => undefined);
    await deps.db
      .update(schema.shipments)
      .set({ courierBookingAt: null })
      .where(sql`${schema.shipments.id} = ${input.shipmentId} and awb is null`);
    throw e;
  }

  let warning: string | null = null;
  let pickupScheduledFor: string | null = null;
  if (provider.books) {
    const r = await requestPickup(deps, input.shipmentId, booking, prepared.pickupRef, now);
    pickupScheduledFor = r.date;
    warning = r.warning;
  }
  return { awb: booking.awb, courierName: booking.courierName, pickupScheduledFor, warning };
}

async function requestPickup(
  deps: FulfilmentDeps,
  shipmentId: string,
  booking: Booking,
  pickupRef: string | null,
  now: Date,
): Promise<{ date: string | null; warning: string | null }> {
  const provider = providerFor(deps, booking.provider);
  const date = istParts(now).date;
  try {
    await provider.schedulePickup(booking, { date, pickupRef });
  } catch (e) {
    return { date: null, warning: courierError(e, 'schedule a pickup').message };
  }
  await deps.db
    .update(schema.shipments)
    .set({ pickupScheduledFor: date })
    .where(sql`${schema.shipments.id} = ${shipmentId}`);
  return { date, warning: null };
}

/** Retry the pickup request for an awb_assigned shipment (staff, after a failure). */
export async function retryCourierPickup(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string },
  opts: Opts = {},
) {
  const now = opts.now ?? new Date();
  const { booking, pickupRef } = await fulfilmentTx(deps, actor, async (fx) => {
    const locked = await lockShipment(fx, input.shipmentId);
    if (locked.shipment.status !== 'awb_assigned') throw invalid('the courier already has it');
    assertMay(fx, locked, 'awb_assigned', 'picked_up_by_courier');
    const [loc] = await fx.tx
      .select({ ref: schema.locations.courierPickupRef })
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${locked.shipment.locationId}`);
    return { booking: bookingOf(locked.shipment), pickupRef: loc?.ref ?? null };
  });
  const r = await requestPickup(deps, input.shipmentId, booking, pickupRef, now);
  if (r.warning) throw new DomainError('courier_error', r.warning, 502);
  return { pickupScheduledFor: r.date };
}

/** The shipping label (PDF) for a booked shipment; staff of the location or admins. */
export async function courierLabel(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string },
): Promise<{ pdf: Uint8Array; awb: string }> {
  const booking = await fulfilmentTx(deps, actor, async (fx) => {
    const locked = await lockShipment(fx, input.shipmentId);
    const mine = rolesFor(fx.actor, locked.shipment, locked.order.userId);
    if (!mine.has('staff') && !mine.has('admin')) throw notFound('shipment');
    return bookingOf(locked.shipment);
  });
  const provider = providerFor(deps, booking.provider);
  let pdf: Uint8Array | null;
  try {
    pdf = await provider.generateLabel(booking);
  } catch (e) {
    throw courierError(e, 'make the label');
  }
  if (!pdf) throw new DomainError('no_label', 'this courier has no printable label', 404);
  return { pdf, awb: booking.awb };
}

/** awb_assigned → picked_up_by_courier, when staff hand the parcel over (stock leaves here). */
export async function markHandedToCourier(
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
      await transition(fx, locked, {
        to: 'picked_up_by_courier',
        reason: 'handed to courier',
        expectVersion: input.expectVersion,
      });
      return { status: locked.shipment.status };
    },
    opts,
  );
}

/** Cancel the provider booking before our own cancellation (cancelShipment calls this). */
export async function cancelCourierBooking(deps: FulfilmentDeps, s: ShipmentRow) {
  if (s.mode !== 'courier' || !s.awb || !s.provider || s.shippedAt) return;
  const provider = providerFor(deps, s.provider);
  if (!provider.books) return;
  try {
    await provider.cancel(bookingOf(s));
  } catch (e) {
    throw courierError(e, 'cancel the booking; try again or cancel it in the courier panel');
  }
}

// ---------------------------------------------------------------- tracking

const COURIER_ACTIVE: readonly ShipmentStatus[] = [
  'awb_assigned',
  'picked_up_by_courier',
  'in_transit',
  'out_for_delivery',
  'ndr',
  'rto_initiated',
];

/**
 * The forward path from `from` to `to` over edges the system may take (BFS, shortest). Empty
 * when `to` is not ahead of `from`: such updates are recorded but do not move the shipment.
 * Cancellation is never taken from a feed (D-080).
 */
export function courierPath(from: ShipmentStatus, to: CourierStatus): ShipmentStatus[] {
  if (to === 'cancelled' || from === to || TERMINAL.has(from)) return [];
  // Booking (awb_assigned) is staff's step; cancellation is never taken from a feed.
  const edges = TRANSITIONS.courier.filter(
    (e) => e.by.includes('system') && e.to !== 'cancelled' && e.to !== 'awb_assigned',
  );
  const prev = new Map<ShipmentStatus, ShipmentStatus>();
  const queue: ShipmentStatus[] = [from];
  const seen = new Set<ShipmentStatus>([from]);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of edges) {
      if (!e.from.includes(cur) || seen.has(e.to)) continue;
      seen.add(e.to);
      prev.set(e.to, cur);
      if (e.to === to) {
        const path: ShipmentStatus[] = [to];
        let p = cur;
        while (p !== from) {
          path.unshift(p);
          p = prev.get(p)!;
        }
        return path;
      }
      queue.push(e.to);
    }
  }
  return [];
}

export interface TrackingApplied {
  shipmentId: string | null;
  recorded: number;
  moved: ShipmentStatus[];
}

/**
 * Store new tracking events (deduped on `dedupeKey`) and move the shipment forward to the
 * latest mapped status. Runs as the system (job or webhook).
 */
export async function applyTracking(
  deps: FulfilmentDeps,
  input: {
    provider: string;
    awb: string;
    events: readonly TrackingEvent[];
    raw?: unknown;
    via: 'provider_webhook' | 'job';
  },
  opts: Opts = {},
): Promise<TrackingApplied> {
  const [row] = await deps.db
    .select({ id: schema.shipments.id })
    .from(schema.shipments)
    .where(
      sql`${schema.shipments.provider} = ${input.provider} and ${schema.shipments.awb} = ${input.awb}`,
    )
    .limit(1);
  if (!row) return { shipmentId: null, recorded: 0, moved: [] };
  return fulfilmentTx(
    deps,
    systemActor(input.via),
    async (fx) => {
      const locked = await lockShipment(fx, row.id);
      const sorted = [...input.events].sort((a, b) => a.at.getTime() - b.at.getTime());
      const fresh: TrackingEvent[] = [];
      for (const e of sorted) {
        const ins = await fx.tx
          .insert(schema.shipmentTrackingEvents)
          .values({
            shipmentId: row.id,
            provider: input.provider as ShipmentRow['provider'] & string,
            providerStatus: e.providerStatus.slice(0, 200),
            mappedStatus: e.mapped,
            locationText: e.location?.slice(0, 200) ?? null,
            eventAt: e.at,
            raw: { note: e.note, ...(input.raw ? { payload: input.raw } : {}) },
            dedupeKey: e.dedupeKey,
          })
          .onConflictDoNothing()
          .returning({ id: schema.shipmentTrackingEvents.id });
        if (ins.length) fresh.push(e);
      }
      const moved: ShipmentStatus[] = [];
      for (const e of fresh) {
        if (!e.mapped) continue;
        const path = courierPath(locked.shipment.status as ShipmentStatus, e.mapped);
        for (const to of path) {
          await transition(fx, locked, {
            to,
            reason:
              to === e.mapped ? `courier: ${e.providerStatus}` : 'courier: implied by a later scan',
            meta: { awb: input.awb, at: e.at.toISOString(), location: e.location },
          });
          await afterCourierMove(fx, locked, to, e.note ?? e.providerStatus);
          moved.push(to);
        }
      }
      if (moved.includes('out_for_delivery') && locked.shipment.status === 'out_for_delivery')
        await courierCodeOut(fx, locked, deps.pepper);
      await fx.tx
        .update(schema.shipments)
        .set({ lastTrackingSyncAt: fx.now })
        .where(sql`${schema.shipments.id} = ${row.id}`);
      return { shipmentId: row.id, recorded: fresh.length, moved };
    },
    opts,
  );
}

/**
 * A courier parcel is out for delivery: issue a delivery code, show it on the order page and
 * send it, as for own delivery (D-194). The customer gives it to the courier at the door.
 */
async function courierCodeOut(fx: FxContext, locked: Locked, pepper: string) {
  const ttl = await readSetting(fx.tx, 'delivery_otp_ttl_minutes', 240, isPositiveInt);
  // A courier day is longer than one own-delivery run: keep the code for at least a day.
  await issueDeliveryOtp(fx, locked.shipment.id, pepper, Math.max(ttl, 24 * 60));
  await queueNotice(fx, locked.order, locked.shipment, 'delivery.otp', {}, { always: true });
}

/** Side effects of reaching a courier state (whoever moved it). */
async function afterCourierMove(fx: FxContext, locked: Locked, to: ShipmentStatus, note: string) {
  const s = locked.shipment;
  if (to === 'ndr') {
    await fx.tx
      .update(schema.shipments)
      .set({
        ndrReason: note.slice(0, 300),
        ndrAction: null,
        deliveryAttempts: sql`${schema.shipments.deliveryAttempts} + 1`,
      })
      .where(sql`${schema.shipments.id} = ${s.id}`);
  }
  if (to === 'rto_delivered') {
    // Back at origin, unsold: goods are refunded for prepaid orders, the delivery fee is not
    // (the courier was paid both ways); COD orders were never paid (D-081).
    const items = await shipmentStock(fx, s.id);
    if (!items.length) return;
    await createReturn(fx, {
      order: locked.order,
      shipmentId: s.id,
      source: 'rto',
      status: 'received',
      lines: items.map((i) => ({
        orderItemId: i.orderItemId,
        shipmentItemId: i.id,
        skuId: i.skuId,
        units: i.quantity,
      })),
      refundShippingOf: null,
      reason: 'returned to origin by the courier',
      refundNow: true,
      codCollected: false,
    });
  }
}

/** Webhook entry: verify, dedupe on webhook_events (source = provider), apply. */
export async function handleShippingWebhook(
  deps: FulfilmentDeps,
  input: { provider: string; headers: Headers; rawBody: string },
  opts: Opts = {},
): Promise<{ status: 'processed' | 'duplicate' | 'ignored' | 'invalid_signature' }> {
  const provider = registry(deps).get(input.provider);
  if (!provider || !provider.books) return { status: 'ignored' };
  if (!provider.verifyWebhook(input.headers, input.rawBody)) return { status: 'invalid_signature' };
  let update;
  try {
    update = provider.parseWebhook(input.rawBody);
  } catch {
    return { status: 'ignored' };
  }
  let payload: unknown;
  try {
    payload = JSON.parse(input.rawBody);
  } catch {
    payload = { body: input.rawBody.slice(0, 2000) };
  }
  const source = `shipping:${provider.name}`;
  const inserted = await deps.db
    .insert(schema.webhookEvents)
    .values({ source, eventId: update.eventId, signatureValid: true, payload: payload as never })
    .onConflictDoNothing()
    .returning({ id: schema.webhookEvents.id });
  let id = inserted[0]?.id;
  if (!id) {
    const [prev] = await deps.db
      .select({ id: schema.webhookEvents.id, processedAt: schema.webhookEvents.processedAt })
      .from(schema.webhookEvents)
      .where(
        sql`${schema.webhookEvents.source} = ${source} and ${schema.webhookEvents.eventId} = ${update.eventId}`,
      );
    if (prev?.processedAt) return { status: 'duplicate' };
    id = prev?.id;
  }
  try {
    const r = await applyTracking(
      deps,
      {
        provider: provider.name,
        awb: update.awb,
        events: update.events,
        raw: payload,
        via: 'provider_webhook',
      },
      opts,
    );
    await deps.db
      .update(schema.webhookEvents)
      .set({ processedAt: sql`now()`, error: r.shipmentId ? null : 'unknown awb' })
      .where(sql`${schema.webhookEvents.id} = ${id!}`);
    return { status: r.shipmentId ? 'processed' : 'ignored' };
  } catch (e) {
    await deps.db
      .update(schema.webhookEvents)
      .set({ error: e instanceof Error ? e.message : String(e) })
      .where(sql`${schema.webhookEvents.id} = ${id!}`);
    throw e;
  }
}

/**
 * Job `courier-tracking` (every 3 h): poll providers for active courier shipments not synced in
 * the last 2.5 h (webhooks normally keep them fresh). Each shipment is its own transaction.
 */
export async function pollCourierTracking(
  deps: FulfilmentDeps,
  opts: { now?: Date; limit?: number } = {},
): Promise<{ checked: number; moved: number; failed: number }> {
  const now = opts.now ?? new Date();
  const reg = registry(deps);
  const bookable = reg.list.filter((p) => p.books).map((p) => p.name);
  if (!bookable.length) return { checked: 0, moved: 0, failed: 0 };
  const stale = new Date(now.getTime() - 150 * 60_000);
  const rows = await deps.db
    .select()
    .from(schema.shipments)
    .where(
      sql`${schema.shipments.mode} = 'courier' and ${schema.shipments.awb} is not null
        and ${schema.shipments.status}::text = any(${`{${COURIER_ACTIVE.join(',')}}`}::text[])
        and ${schema.shipments.provider}::text = any(${`{${bookable.join(',')}}`}::text[])
        and (${schema.shipments.lastTrackingSyncAt} is null or ${schema.shipments.lastTrackingSyncAt} < ${stale.toISOString()}::timestamptz)`,
    )
    .orderBy(sql`${schema.shipments.lastTrackingSyncAt} asc nulls first`)
    .limit(opts.limit ?? 200);
  let moved = 0;
  let failed = 0;
  for (const s of rows) {
    try {
      const b = bookingOf(s);
      const events = await providerFor(deps, b.provider).track(b);
      const r = await applyTracking(
        deps,
        { provider: b.provider, awb: b.awb, events, via: 'job' },
        { now },
      );
      if (r.moved.length) moved += 1;
    } catch {
      failed += 1;
    }
  }
  return { checked: rows.length, moved, failed };
}

// ---------------------------------------------------------------- NDR / RTO / manual moves

/**
 * Admin NDR decision (SPEC §9.4): ask the courier to reattempt, or return the parcel. The
 * provider is told first; a reattempt waits for the courier's next scan, a return moves the
 * shipment to rto_initiated now.
 */
export async function decideNdr(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; action: 'reattempt' | 'rto'; note: string },
  opts: Opts = {},
) {
  const note = input.note?.trim() ?? '';
  if (input.action === 'reattempt' && !note)
    throw invalid('add a note for the courier (new time, landmark or phone)');
  const s = await fulfilmentTx(deps, actor, async (fx) => {
    const locked = await lockShipment(fx, input.shipmentId);
    if (locked.shipment.status !== 'ndr') throw invalid('this shipment is not waiting on an NDR');
    const mine = rolesFor(fx.actor, locked.shipment, locked.order.userId);
    if (!mine.has('admin')) throw forbidden('only admins decide NDRs');
    return locked.shipment;
  });
  const provider = providerFor(deps, s.provider);
  if (provider.books && provider.ndrAction)
    try {
      await provider.ndrAction(bookingOf(s), input.action, note);
    } catch (e) {
      throw courierError(e, 'take the NDR instruction');
    }
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      if (locked.shipment.status !== 'ndr') throw invalid('this shipment changed meanwhile');
      await fx.tx
        .update(schema.shipments)
        .set({ ndrAction: input.action })
        .where(sql`${schema.shipments.id} = ${locked.shipment.id}`);
      await fx.audit({
        action: 'shipment.ndr_decision',
        entityType: 'shipment',
        entityId: locked.shipment.id,
        after: { action: input.action, note },
      });
      if (input.action === 'rto')
        await transition(fx, locked, {
          to: 'rto_initiated',
          reason: note || 'NDR: return to origin',
        });
      return { status: locked.shipment.status };
    },
    opts,
  );
}

/**
 * Move a courier shipment by hand: for manual AWBs (no feed) and for admins correcting a
 * missed scan. Staff may only confirm a returned parcel (rto_delivered); admins any edge the
 * machine gives them. Side effects match the feed (NDR reason, RTO return).
 */
export async function setCourierStatus(
  deps: FulfilmentDeps,
  actor: FulfilmentActor,
  input: { shipmentId: string; to: ShipmentStatus; reason: string; expectVersion?: number | null },
  opts: Opts = {},
) {
  const reason = input.reason?.trim();
  if (!reason) throw invalid('give a reason');
  if (input.to === 'cancelled') throw invalid('use Cancel shipment to cancel');
  return fulfilmentTx(
    deps,
    actor,
    async (fx) => {
      const locked = await lockShipment(fx, input.shipmentId);
      if (locked.shipment.mode !== 'courier') throw invalid('this is not a courier shipment');
      await transition(fx, locked, {
        to: input.to,
        reason,
        expectVersion: input.expectVersion,
        onlyAs: input.to === 'rto_delivered' ? ['staff', 'admin'] : ['admin'],
      });
      await afterCourierMove(fx, locked, input.to, reason);
      if (input.to === 'out_for_delivery') await courierCodeOut(fx, locked, deps.pepper);
      return { status: locked.shipment.status };
    },
    opts,
  );
}
