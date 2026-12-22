import { type Database, type Executor, schema, sql, writeAudit } from '@gk/db';
import { DomainError, invalid, notFound } from '../errors';
import { addDaysIst, hhmmToMinutes, istMidnight, istParts, weekdayOf } from '../time';

/**
 * Pickup slots (D-129). A store that sets a slot length and capacity lets customers book when
 * they will collect; each slot takes at most `capacity` pickups, so peak-season queues spread
 * out. Slots come from the store's pickup hours (IST) between the day the order is ready and
 * its collect-by date (at most 7 days).
 */

type Hours = Partial<Record<string, [string, string][]>>;

export interface PickupSlot {
  startsAt: string;
  endsAt: string;
  /** IST calendar date and "HH:MM" start, for display. */
  date: string;
  time: string;
  remaining: number;
}

export interface SlotPlan {
  enabled: boolean;
  bookedAt: string | null;
  slots: PickupSlot[];
}

const LIVE = sql`status not in ('cancelled', 'expired')`;
const BOOKABLE = ['awaiting_transfer', 'confirmed', 'packing', 'ready_for_pickup'];

/** Every slot start in [from, to] (IST dates) from the pickup hours. Pure. */
export function slotStarts(
  hours: Hours,
  minutes: number,
  fromDate: string,
  toDate: string,
  now: Date,
): { start: Date; end: Date; date: string; time: string }[] {
  const out: { start: Date; end: Date; date: string; time: string }[] = [];
  const nowIst = istParts(now);
  for (let d = fromDate, n = 0; d <= toDate && n < 8; d = addDaysIst(d, 1), n++) {
    for (const [open, close] of hours[weekdayOf(d)] ?? []) {
      const a = hhmmToMinutes(open);
      const b = hhmmToMinutes(close);
      for (let m = a; m + minutes <= b; m += minutes) {
        // Not in the past, and not starting within the next 30 minutes.
        if (d === nowIst.date && m < nowIst.minutes + 30) continue;
        if (d < nowIst.date) continue;
        const start = new Date(istMidnight(d).getTime() + m * 60_000);
        const hh = String(Math.floor(m / 60)).padStart(2, '0');
        const mm = String(m % 60).padStart(2, '0');
        out.push({
          start,
          end: new Date(start.getTime() + minutes * 60_000),
          date: d,
          time: `${hh}:${mm}`,
        });
      }
    }
  }
  return out;
}

async function shipmentFor(db: Executor, userId: string, shipmentId: string) {
  const [r] = (await db.execute(sql`
    select s.id, s.location_id, s.mode, s.status, s.pickup_slot_at, s.pickup_window,
           l.pickup_hours, l.pickup_slot_minutes, l.pickup_slot_capacity
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      join ${schema.locations} l on l.id = s.location_id
     where s.id = ${shipmentId} and o.user_id = ${userId}`)) as unknown as {
    id: string;
    location_id: string;
    mode: string;
    status: string;
    pickup_slot_at: Date | string | null;
    pickup_window: { readyDate?: string; collectBy?: string } | null;
    pickup_hours: Hours;
    pickup_slot_minutes: number | null;
    pickup_slot_capacity: number | null;
  }[];
  return r ?? null;
}

/** The slots a customer may book for their pickup shipment, with what is left in each. */
export async function pickupSlots(
  db: Executor,
  userId: string,
  shipmentId: string,
  now = new Date(),
): Promise<SlotPlan> {
  const s = await shipmentFor(db, userId, shipmentId);
  if (!s) throw notFound('shipment');
  const bookedAt = s.pickup_slot_at ? new Date(s.pickup_slot_at).toISOString() : null;
  const minutes = s.pickup_slot_minutes;
  const capacity = s.pickup_slot_capacity;
  if (s.mode !== 'pickup' || !minutes || !capacity || !BOOKABLE.includes(s.status))
    return { enabled: false, bookedAt, slots: [] };
  const today = istParts(now).date;
  const ready =
    s.pickup_window?.readyDate && s.pickup_window.readyDate > today
      ? s.pickup_window.readyDate
      : today;
  const last = s.pickup_window?.collectBy ?? addDaysIst(ready, 6);
  const starts = slotStarts(
    s.pickup_hours,
    minutes,
    ready,
    last < addDaysIst(ready, 6) ? last : addDaysIst(ready, 6),
    now,
  );
  if (!starts.length) return { enabled: true, bookedAt, slots: [] };
  const counts = (await db.execute(sql`
    select pickup_slot_at, count(*)::int as n from ${schema.shipments}
     where location_id = ${s.location_id} and ${LIVE} and id <> ${s.id}
       and pickup_slot_at >= ${starts[0]!.start.toISOString()}::timestamptz
       and pickup_slot_at <= ${starts[starts.length - 1]!.start.toISOString()}::timestamptz
     group by pickup_slot_at`)) as unknown as { pickup_slot_at: Date | string; n: number }[];
  const used = new Map(counts.map((c) => [new Date(c.pickup_slot_at).getTime(), c.n]));
  return {
    enabled: true,
    bookedAt,
    slots: starts.map((x) => ({
      startsAt: x.start.toISOString(),
      endsAt: x.end.toISOString(),
      date: x.date,
      time: x.time,
      remaining: Math.max(0, capacity - (used.get(x.start.getTime()) ?? 0)),
    })),
  };
}

/** Book (or move) the pickup slot. Capacity is checked under a per-slot lock. */
export async function bookPickupSlot(
  db: Database,
  userId: string,
  shipmentId: string,
  startsAt: string,
  now = new Date(),
): Promise<string> {
  const at = new Date(startsAt);
  if (Number.isNaN(at.getTime())) throw invalid('choose a slot');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${schema.shipments} where id = ${shipmentId} for update`);
    const plan = await pickupSlots(tx, userId, shipmentId, now);
    if (!plan.enabled) throw new DomainError('slots_unavailable', 'this pickup has no slots', 422);
    const slot = plan.slots.find((x) => new Date(x.startsAt).getTime() === at.getTime());
    if (!slot) throw new DomainError('slot_unavailable', 'that slot is not available', 422);
    const s = (await shipmentFor(tx, userId, shipmentId))!;
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`slot:${s.location_id}:${slot.startsAt}`}))`,
    );
    const [n] = (await tx.execute(sql`
      select count(*)::int as n from ${schema.shipments}
       where location_id = ${s.location_id} and ${LIVE} and id <> ${shipmentId}
         and pickup_slot_at = ${slot.startsAt}::timestamptz`)) as unknown as { n: number }[];
    const [cap] = (await tx.execute(sql`
      select pickup_slot_capacity as c from ${schema.locations} where id = ${s.location_id}`)) as unknown as {
      c: number;
    }[];
    if ((n?.n ?? 0) >= (cap?.c ?? 0))
      throw new DomainError('slot_full', 'that slot has just filled up; pick another', 409);
    await tx
      .update(schema.shipments)
      .set({ pickupSlotAt: at, updatedAt: new Date() })
      .where(sql`${schema.shipments.id} = ${shipmentId}`);
    await writeAudit(tx, {
      action: 'shipment.pickup_slot',
      entityType: 'shipment',
      entityId: shipmentId,
      actorType: 'user',
      actorId: userId,
      before: { pickupSlotAt: plan.bookedAt },
      after: { pickupSlotAt: slot.startsAt },
    });
    return slot.startsAt;
  });
}

export interface SlotBoardRow {
  slotAt: string | null;
  shipmentId: string;
  shipmentNo: string;
  orderNo: string;
  status: string;
  customer: string | null;
}

export interface StoreDay {
  date: string;
  toPack: number;
  ready: number;
  collectedToday: number;
  packedToday: number;
  dailyPackTarget: number | null;
  slotMinutes: number | null;
  slotCapacity: number | null;
  /** Pickups booked for the day by slot, plus ready ones without a slot (slotAt null). */
  board: SlotBoardRow[];
}

/** The store's day at a glance for the peak season (staff of the store; caller checks). */
export async function storeDay(
  db: Executor,
  locationId: string,
  now = new Date(),
): Promise<StoreDay> {
  const date = istParts(now).date;
  const start = istMidnight(date).toISOString();
  const end = istMidnight(addDaysIst(date, 1)).toISOString();
  const [loc] = (await db.execute(sql`
    select daily_pack_target, pickup_slot_minutes, pickup_slot_capacity
      from ${schema.locations} where id = ${locationId}`)) as unknown as {
    daily_pack_target: number | null;
    pickup_slot_minutes: number | null;
    pickup_slot_capacity: number | null;
  }[];
  if (!loc) throw notFound('location');
  const [c] = (await db.execute(sql`
    select count(*) filter (where status in ('confirmed', 'packing'))::int as to_pack,
           count(*) filter (where status in ('ready_for_pickup'))::int as ready,
           count(*) filter (where mode = 'pickup' and status = 'delivered'
             and delivered_at >= ${start}::timestamptz and delivered_at < ${end}::timestamptz)::int as collected,
           count(*) filter (where packed_at >= ${start}::timestamptz and packed_at < ${end}::timestamptz)::int as packed
      from ${schema.shipments} where location_id = ${locationId}`)) as unknown as {
    to_pack: number;
    ready: number;
    collected: number;
    packed: number;
  }[];
  const board = (await db.execute(sql`
    select s.pickup_slot_at, s.id, s.shipment_no, o.order_no, s.status,
           coalesce(o.address_snapshot->>'name', p.full_name) as customer
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      left join ${schema.profiles} p on p.id = o.user_id
     where s.location_id = ${locationId} and s.mode = 'pickup'
       and ((s.pickup_slot_at >= ${start}::timestamptz and s.pickup_slot_at < ${end}::timestamptz
             and s.status not in ('cancelled', 'expired'))
         or (s.status = 'ready_for_pickup' and s.pickup_slot_at is null))
     order by s.pickup_slot_at nulls last, s.shipment_no
     limit 300`)) as unknown as {
    pickup_slot_at: Date | string | null;
    id: string;
    shipment_no: string;
    order_no: string;
    status: string;
    customer: string | null;
  }[];
  return {
    date,
    toPack: c?.to_pack ?? 0,
    ready: c?.ready ?? 0,
    collectedToday: c?.collected ?? 0,
    packedToday: c?.packed ?? 0,
    dailyPackTarget: loc.daily_pack_target,
    slotMinutes: loc.pickup_slot_minutes,
    slotCapacity: loc.pickup_slot_capacity,
    board: board.map((b) => ({
      slotAt: b.pickup_slot_at ? new Date(b.pickup_slot_at).toISOString() : null,
      shipmentId: b.id,
      shipmentNo: b.shipment_no,
      orderNo: b.order_no,
      status: b.status,
      customer: b.customer,
    })),
  };
}

/** Store managers set slot length, capacity and the daily packing target (caller checks role). */
export async function setStoreCapacity(
  db: Database,
  actorId: string,
  locationId: string,
  input: {
    slotMinutes: number | null;
    slotCapacity: number | null;
    dailyPackTarget: number | null;
  },
): Promise<void> {
  const { slotMinutes, slotCapacity, dailyPackTarget } = input;
  if (slotMinutes !== null && ![15, 20, 30, 45, 60, 90, 120].includes(slotMinutes))
    throw invalid('slot length must be 15, 20, 30, 45, 60, 90 or 120 minutes');
  if ((slotMinutes === null) !== (slotCapacity === null))
    throw invalid('give both the slot length and how many pickups fit in one, or neither');
  if (
    slotCapacity !== null &&
    (!Number.isInteger(slotCapacity) || slotCapacity < 1 || slotCapacity > 500)
  )
    throw invalid('pickups per slot must be 1 to 500');
  if (
    dailyPackTarget !== null &&
    (!Number.isInteger(dailyPackTarget) || dailyPackTarget < 1 || dailyPackTarget > 10000)
  )
    throw invalid('daily target must be 1 to 10000');
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({
        slotMinutes: schema.locations.pickupSlotMinutes,
        slotCapacity: schema.locations.pickupSlotCapacity,
        dailyPackTarget: schema.locations.dailyPackTarget,
      })
      .from(schema.locations)
      .where(sql`${schema.locations.id} = ${locationId}`)
      .for('update');
    if (!before) throw notFound('location');
    await tx
      .update(schema.locations)
      .set({
        pickupSlotMinutes: slotMinutes,
        pickupSlotCapacity: slotCapacity,
        dailyPackTarget,
        updatedAt: new Date(),
      })
      .where(sql`${schema.locations.id} = ${locationId}`);
    await writeAudit(tx, {
      action: 'location.capacity',
      entityType: 'location',
      entityId: locationId,
      actorType: 'user',
      actorId,
      before,
      after: input,
    });
  });
}
