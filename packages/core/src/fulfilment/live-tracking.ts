import { type Executor, schema, sql } from '@gk/db';
import { haversineKm } from '@gk/geo';
import { positionInputSchema, type PositionInput } from '@gk/validators';
import { DomainError, invalid, notFound } from '../errors';

/**
 * Live tracking (D-205). While an own-delivery shipment is out for delivery, the assigned
 * delivery person's phone or browser reports its position; the order's customer sees the latest
 * one on a map. Only the latest point is kept, and `transition()` deletes it when the drop ends.
 */

/** Positions older than this are not shown (the phone stopped sharing). */
export const LIVE_STALE_MINUTES = 10;
/** Writes closer together than this are ignored, so a chatty client costs one row update. */
export const LIVE_MIN_INTERVAL_SECONDS = 8;

/** Roads wind: straight-line distance × this ≈ road distance in a city. */
const ROAD_FACTOR = 1.35;
/** A two-wheeler in city traffic, km/h. */
const CITY_SPEED_KMH = 18;

/** A rough arrival estimate in minutes from the straight-line distance (at least 1). */
export function etaMinutes(straightKm: number): number {
  return Math.max(1, Math.round(((straightKm * ROAD_FACTOR) / CITY_SPEED_KMH) * 60));
}

export interface LivePoint {
  lat: number;
  lng: number;
}

export interface LiveTracking {
  /** True while the shipment is out for delivery with our own delivery person. */
  active: boolean;
  /** The latest fresh position, or null when none has arrived (or it went stale). */
  position: (LivePoint & { accuracyM: number | null; updatedAt: string }) | null;
  /** The customer's map pin from the order address (D-203), when they set one. */
  destination: LivePoint | null;
  /** Where the parcel left from. */
  store: (LivePoint & { name: string }) | null;
  /** Straight-line distance to the pin, km (1 decimal), when both points are known. */
  distanceKm: number | null;
  etaMinutes: number | null;
  /** The delivery person's first name, for "Ravi is on the way". */
  agentFirstName: string | null;
}

/**
 * Save the delivery person's position. Only the agent assigned to an own-delivery shipment
 * that is out for delivery may report; anything else is `not_tracking` (409), which tells the
 * client to stop sharing.
 */
export async function reportPosition(
  db: Executor,
  userId: string,
  shipmentId: string,
  raw: PositionInput,
  now: Date = new Date(),
): Promise<{ saved: boolean }> {
  const parsed = positionInputSchema.safeParse(raw);
  if (!parsed.success) throw invalid('invalid position');
  const p = parsed.data;
  const [s] = (await db.execute(sql`
    select id from ${schema.shipments}
     where id = ${shipmentId} and agent_id = ${userId}
       and mode = 'own_delivery' and status = 'out_for_delivery'`)) as unknown as {
    id: string;
  }[];
  if (!s)
    throw new DomainError('not_tracking', 'this delivery is not being tracked now', 409, {
      shipmentId,
    });
  // A phone clock can be off; never store a time in the future.
  const recordedAt = p.recordedAt && p.recordedAt < now ? p.recordedAt : now;
  const rows = (await db.execute(sql`
    insert into ${schema.deliveryPositions}
      (shipment_id, agent_id, lat, lng, accuracy_m, recorded_at, updated_at)
    values (${shipmentId}, ${userId}, ${p.lat}, ${p.lng}, ${p.accuracyM ?? null},
            ${recordedAt.toISOString()}, ${now.toISOString()})
    on conflict (shipment_id) do update set
      agent_id = excluded.agent_id, lat = excluded.lat, lng = excluded.lng,
      accuracy_m = excluded.accuracy_m, recorded_at = excluded.recorded_at,
      updated_at = excluded.updated_at
    where delivery_positions.updated_at
          < ${now.toISOString()}::timestamptz - make_interval(secs => ${LIVE_MIN_INTERVAL_SECONDS})
    returning shipment_id`)) as unknown as { shipment_id: string }[];
  return { saved: rows.length > 0 };
}

const num = (v: unknown) => (v == null ? null : Number(v));
const point = (lat: unknown, lng: unknown): LivePoint | null => {
  const a = num(lat);
  const b = num(lng);
  return a != null && b != null && Number.isFinite(a) && Number.isFinite(b)
    ? { lat: a, lng: b }
    : null;
};

/** What the order's customer may see of a shipment's live position. */
export async function liveTracking(
  db: Executor,
  userId: string,
  shipmentId: string,
  now: Date = new Date(),
): Promise<LiveTracking> {
  const [r] = (await db.execute(sql`
    select s.mode, s.status, o.address_snapshot->>'lat' as dest_lat,
           o.address_snapshot->>'lng' as dest_lng,
           l.name as store_name, l.lat as store_lat, l.lng as store_lng,
           p.lat, p.lng, p.accuracy_m, p.updated_at,
           split_part(coalesce(nullif(trim(a.full_name), ''), ''), ' ', 1) as agent_first
      from ${schema.shipments} s
      join ${schema.orders} o on o.id = s.order_id
      join ${schema.locations} l on l.id = s.location_id
      left join ${schema.deliveryPositions} p on p.shipment_id = s.id
       and p.updated_at > ${now.toISOString()}::timestamptz
                         - make_interval(mins => ${LIVE_STALE_MINUTES})
      left join ${schema.profiles} a on a.id = s.agent_id
     where s.id = ${shipmentId} and o.user_id = ${userId}`)) as unknown as {
    mode: string;
    status: string;
    dest_lat: string | null;
    dest_lng: string | null;
    store_name: string;
    store_lat: number | null;
    store_lng: number | null;
    lat: number | null;
    lng: number | null;
    accuracy_m: number | null;
    updated_at: string | Date | null;
    agent_first: string | null;
  }[];
  if (!r) throw notFound('shipment');
  const active = r.mode === 'own_delivery' && r.status === 'out_for_delivery';
  const destination = point(r.dest_lat, r.dest_lng);
  const store = point(r.store_lat, r.store_lng);
  const here = active ? point(r.lat, r.lng) : null;
  const km = here && destination ? haversineKm(here, destination) : null;
  return {
    active,
    position:
      here && r.updated_at
        ? {
            ...here,
            accuracyM: r.accuracy_m,
            updatedAt: new Date(r.updated_at).toISOString(),
          }
        : null,
    destination: active ? destination : null,
    store: active && store ? { ...store, name: r.store_name } : null,
    distanceKm: km == null ? null : Math.round(km * 10) / 10,
    etaMinutes: km == null ? null : etaMinutes(km),
    agentFirstName: active ? r.agent_first || null : null,
  };
}
