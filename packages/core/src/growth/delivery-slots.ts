import { type Database, type Executor, schema, sql, writeAudit } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { DomainError, invalid, notFound } from '../errors';
import { assertAtLocation } from '../inventory/ledger';
import { addDaysIst, hhmmToMinutes, istMidnight, istParts, type Weekday, weekdayOf } from '../time';
import type { SlotPlan } from './slots';

/**
 * Delivery windows (DECISIONS D-165). A store that delivers with its own agents can set daily
 * windows (e.g. 09:00–12:00, 14:00–17:00) and how many drops fit in one. Parents with an
 * own-delivery shipment then pick a window on the order page; agents see their drops grouped by
 * window. Courier shipments have no windows (the courier sets the day).
 */
type Windows = Partial<Record<string, [string, string][]>>;
export const DELIVERY_DAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** How far ahead parents can book, and how soon before a window it closes. */
export const DELIVERY_BOOK_DAYS = 7;
export const DELIVERY_CUTOFF_MINUTES = 3 * 60;
const BOOKABLE = ['awaiting_transfer', 'awaiting_stock', 'confirmed', 'packing', 'rescheduled'];
const LIVE = sql`status not in ('cancelled', 'delivered', 'rejected_at_door')`;

const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Every window in [fromDate, toDate] (IST), skipping past ones and those closing soon. Pure. */
export function deliveryWindowStarts(
  windows: Windows,
  fromDate: string,
  toDate: string,
  now: Date,
): { start: Date; end: Date; date: string; time: string }[] {
  const out: { start: Date; end: Date; date: string; time: string }[] = [];
  const cutoff = now.getTime() + DELIVERY_CUTOFF_MINUTES * 60_000;
  for (let d = fromDate, n = 0; d <= toDate && n < 14; d = addDaysIst(d, 1), n++) {
    for (const [a, b] of [...(windows[weekdayOf(d)] ?? [])].sort((x, y) =>
      x[0].localeCompare(y[0]),
    )) {
      const start = new Date(istMidnight(d).getTime() + hhmmToMinutes(a) * 60_000);
      const end = new Date(istMidnight(d).getTime() + hhmmToMinutes(b) * 60_000);
      if (start.getTime() < cutoff) continue;
      out.push({
        start,
        end,
        date: d,
        time: `${hhmm(hhmmToMinutes(a))}–${hhmm(hhmmToMinutes(b))}`,
      });
    }
  }
  return out;
}

async function shipmentFor(db: Executor, userId: string, shipmentId: string) {
  const [r] = (await db.execute(sql`
    select s.id, s.location_id, s.mode::text as mode, s.status::text as status,
           s.delivery_slot_start, s.eta_min_date, s.rescheduled_for,
           l.delivery_windows, l.delivery_window_capacity
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      join ${schema.locations} l on l.id = s.location_id
     where s.id = ${shipmentId} and o.user_id = ${userId}`)) as unknown as {
    id: string;
    location_id: string;
    mode: string;
    status: string;
    delivery_slot_start: Date | string | null;
    eta_min_date: string | null;
    rescheduled_for: string | null;
    delivery_windows: Windows | null;
    delivery_window_capacity: number | null;
  }[];
  return r ?? null;
}

/**
 * The windows a customer may book for an own-delivery shipment, with what is left in each.
 * Same shape as pickup slots (`time` is the window, e.g. "09:00–12:00").
 */
export async function deliverySlots(
  db: Executor,
  userId: string,
  shipmentId: string,
  now = new Date(),
): Promise<SlotPlan> {
  const s = await shipmentFor(db, userId, shipmentId);
  if (!s) throw notFound('shipment');
  const bookedAt = s.delivery_slot_start ? new Date(s.delivery_slot_start).toISOString() : null;
  const cap = s.delivery_window_capacity;
  const windows = s.delivery_windows;
  const hasWindows = !!windows && Object.values(windows).some((w) => w && w.length);
  if (s.mode !== 'own_delivery' || !cap || !hasWindows || !BOOKABLE.includes(s.status))
    return { enabled: false, bookedAt, slots: [] };
  // From tomorrow, or the expected delivery date / the day the parent asked for if later.
  const tomorrow = addDaysIst(istParts(now).date, 1);
  const from = [tomorrow, s.eta_min_date ?? '', s.rescheduled_for ?? ''].sort().at(-1)!;
  const starts = deliveryWindowStarts(windows, from, addDaysIst(from, DELIVERY_BOOK_DAYS - 1), now);
  if (!starts.length) return { enabled: true, bookedAt, slots: [] };
  const counts = (await db.execute(sql`
    select delivery_slot_start as at, count(*)::int as n from ${schema.shipments}
     where location_id = ${s.location_id} and ${LIVE} and id <> ${s.id}
       and delivery_slot_start >= ${starts[0]!.start.toISOString()}::timestamptz
       and delivery_slot_start <= ${starts.at(-1)!.start.toISOString()}::timestamptz
     group by delivery_slot_start`)) as unknown as { at: Date | string; n: number }[];
  const used = new Map(counts.map((c) => [new Date(c.at).getTime(), c.n]));
  return {
    enabled: true,
    bookedAt,
    slots: starts.map((x) => ({
      startsAt: x.start.toISOString(),
      endsAt: x.end.toISOString(),
      date: x.date,
      time: x.time,
      remaining: Math.max(0, cap - (used.get(x.start.getTime()) ?? 0)),
    })),
  };
}

/** Book (or move) the delivery window. Capacity is checked under a per-window lock. */
export async function bookDeliverySlot(
  db: Database,
  userId: string,
  shipmentId: string,
  startsAt: string,
  now = new Date(),
): Promise<{ startsAt: string; endsAt: string }> {
  const at = new Date(startsAt);
  if (Number.isNaN(at.getTime())) throw invalid('choose a delivery window');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${schema.shipments} where id = ${shipmentId} for update`);
    const plan = await deliverySlots(tx, userId, shipmentId, now);
    if (!plan.enabled)
      throw new DomainError('slots_unavailable', 'this delivery has no time windows', 422);
    const slot = plan.slots.find((x) => new Date(x.startsAt).getTime() === at.getTime());
    if (!slot) throw new DomainError('slot_unavailable', 'that window is not available', 422);
    const s = (await shipmentFor(tx, userId, shipmentId))!;
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`dslot:${s.location_id}:${slot.startsAt}`}))`,
    );
    const [n] = (await tx.execute(sql`
      select count(*)::int as n from ${schema.shipments}
       where location_id = ${s.location_id} and ${LIVE} and id <> ${shipmentId}
         and delivery_slot_start = ${slot.startsAt}::timestamptz`)) as unknown as { n: number }[];
    if ((n?.n ?? 0) >= (s.delivery_window_capacity ?? 0))
      throw new DomainError('slot_full', 'that window has just filled up; pick another', 409);
    await tx
      .update(schema.shipments)
      .set({ deliverySlotStart: at, deliverySlotEnd: new Date(slot.endsAt), updatedAt: new Date() })
      .where(sql`${schema.shipments.id} = ${shipmentId}`);
    await writeAudit(tx, {
      action: 'shipment.delivery_slot',
      entityType: 'shipment',
      entityId: shipmentId,
      actorType: 'user',
      actorId: userId,
      before: { deliverySlotStart: plan.bookedAt },
      after: { deliverySlotStart: slot.startsAt, deliverySlotEnd: slot.endsAt },
    });
    return { startsAt: slot.startsAt, endsAt: slot.endsAt };
  });
}

export interface DeliveryWindowSettings {
  /** Windows as "HH:MM-HH:MM", the same every open day. */
  windows: { start: string; end: string }[];
  days: Weekday[];
  capacity: number | null;
}

/** The store's delivery windows, flattened for the settings form. */
export async function getDeliveryWindows(
  ctx: AdminContext,
  locationId: string,
): Promise<DeliveryWindowSettings> {
  assertAtLocation(ctx.actor, locationId, 'staff');
  const [l] = (await ctx.db.execute(sql`
    select delivery_windows, delivery_window_capacity from ${schema.locations}
     where id = ${locationId}`)) as unknown as {
    delivery_windows: Windows | null;
    delivery_window_capacity: number | null;
  }[];
  if (!l) throw notFound('location');
  const w = l.delivery_windows ?? {};
  const days = DELIVERY_DAYS.filter((d) => (w[d] ?? []).length > 0);
  const first = days.length ? (w[days[0]!] ?? []) : [];
  return {
    windows: first.map(([start, end]) => ({ start, end })),
    days,
    capacity: l.delivery_window_capacity,
  };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Parse "09:00-12:00, 14:00-17:00" into windows. Pure; throws on bad input. */
export function parseWindows(text: string): { start: string; end: string }[] {
  const parts = text
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out = parts.map((p) => {
    const m = /^(\d{1,2}:\d{2})\s*[-–to]+\s*(\d{1,2}:\d{2})$/.exec(p);
    const pad = (x: string) => x.padStart(5, '0');
    if (!m || !TIME_RE.test(pad(m[1]!)) || !TIME_RE.test(pad(m[2]!)))
      throw invalid(`write each window as 09:00-12:00 (got "${p}")`);
    const [start, end] = [pad(m[1]!), pad(m[2]!)];
    if (hhmmToMinutes(end) - hhmmToMinutes(start) < 30)
      throw invalid(`a window must be at least 30 minutes (${p})`);
    return { start, end };
  });
  out.sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < out.length; i++)
    if (out[i]!.start < out[i - 1]!.end) throw invalid('delivery windows must not overlap');
  if (out.length > 8) throw invalid('at most 8 windows a day');
  return out;
}

/**
 * Set (or clear, with no windows) the store's delivery windows; the store manager or an admin.
 * Bookings already made keep their window.
 */
export async function setDeliveryWindows(
  ctx: AdminContext,
  locationId: string,
  input: DeliveryWindowSettings,
): Promise<void> {
  assertAtLocation(ctx.actor, locationId, 'manager');
  const off = input.windows.length === 0;
  if (!off) {
    if (!input.days.length) throw invalid('choose the days you deliver');
    if (
      !input.capacity ||
      !Number.isInteger(input.capacity) ||
      input.capacity < 1 ||
      input.capacity > 500
    )
      throw invalid('drops per window must be 1 to 500');
  }
  const value: Windows | null = off
    ? null
    : Object.fromEntries(
        input.days.map((d) => [d, input.windows.map((w) => [w.start, w.end] as [string, string])]),
      );
  await ctx.db.transaction(async (tx) => {
    const [before] = await tx
      .select({
        windows: schema.locations.deliveryWindows,
        capacity: schema.locations.deliveryWindowCapacity,
      })
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${locationId}`)
      .for('update');
    if (!before) throw notFound('location');
    await tx
      .update(schema.locations)
      .set({
        deliveryWindows: value,
        deliveryWindowCapacity: off ? null : input.capacity,
        updatedAt: new Date(),
      })
      .where(sql`${schema.locations.id} = ${locationId}`);
    await writeAudit(tx, {
      action: 'location.delivery_windows',
      entityType: 'location',
      entityId: locationId,
      actorType: 'user',
      actorId: ctx.actor.userId,
      ip: ctx.ip ?? null,
      before,
      after: { windows: value, capacity: off ? null : input.capacity },
    });
  });
}

/** IST date and "09:00–12:00" label of a booked window, for lists. Pure. */
export function windowLabel(start: string | null, end: string | null) {
  if (!start || !end) return null;
  const a = istParts(new Date(start));
  const b = istParts(new Date(end));
  return { date: a.date, time: `${hhmm(a.minutes)}–${hhmm(b.minutes)}` };
}
