import { type Executor, schema, sql } from '@gk/db';
import type { PickupHours } from '@gk/db/schema';
import { TtlCache } from '../cache';

export interface PincodeInfo {
  pincode: string;
  city: string;
  district: string;
  state: string;
  lat: number | null;
  lng: number | null;
}

export interface ModeEta {
  etaMinDays: number;
  etaMaxDays: number;
}

/** A location that can serve the pincode in at least one mode. */
export interface CandidateLocation {
  locationId: string;
  code: string;
  name: string;
  type: 'central_warehouse' | 'school_store';
  city: string;
  schoolName: string | null;
  pickupHours: PickupHours;
  /** Present only for modes this location offers for this pincode. */
  pickup?: ModeEta;
  ownDelivery?: ModeEta;
  courier?: ModeEta;
}

export interface ServiceContext {
  pincode: string;
  known: boolean;
  info: PincodeInfo | null;
  candidates: CandidateLocation[];
}

const contextCache = new TtlCache<string, ServiceContext>(5 * 60_000, 20_000);

/** Clear after any change to locations or service areas. */
export function invalidateServiceContexts(): void {
  contextCache.clear();
}

export async function lookupPincode(db: Executor, pincode: string): Promise<PincodeInfo | null> {
  const rows = await db
    .select()
    .from(schema.pincodes)
    .where(sql`${schema.pincodes.pincode} = ${pincode}`)
    .limit(1);
  const r = rows[0];
  return r
    ? {
        pincode: r.pincode,
        city: r.city,
        district: r.district,
        state: r.state,
        lat: r.lat,
        lng: r.lng,
      }
    : null;
}

type AreaRow = {
  location_id: string;
  code: string;
  name: string;
  type: 'central_warehouse' | 'school_store';
  city: string;
  pickup_enabled: boolean;
  local_delivery_enabled: boolean;
  pickup_hours: PickupHours;
  school_name: string | null;
  mode: 'pickup' | 'own_delivery' | 'courier';
  eta_min_days: number;
  eta_max_days: number;
  specificity: number;
};

/**
 * Which locations serve this pincode and how (SPEC §4). Rules:
 * - pickup: school stores in the user's city with pickup enabled (service-area row by city or pincode);
 * - own_delivery: rows matching the pincode (or city) at stores with local delivery enabled;
 * - courier: rows matching pincode / city / state / all-India; the most specific row wins for ETA.
 * Cached per pincode for 5 minutes.
 */
export async function getServiceContext(
  db: Executor,
  pincode: string,
  opts: { fresh?: boolean } = {},
): Promise<ServiceContext> {
  if (!opts.fresh) {
    const hit = contextCache.get(pincode);
    if (hit) return hit;
  }
  const info = await lookupPincode(db, pincode);
  if (!info) {
    const ctx: ServiceContext = { pincode, known: false, info: null, candidates: [] };
    contextCache.set(pincode, ctx);
    return ctx;
  }

  const rows = (await db.execute<AreaRow>(sql`
    select l.id as location_id, l.code, l.name, l.type, l.city, l.pickup_enabled, l.local_delivery_enabled,
           l.pickup_hours, s.name as school_name, a.mode, a.eta_min_days, a.eta_max_days,
           case when a.pincode is not null then 4 when a.city is not null then 3 when a.state is not null then 2 else 1 end as specificity
    from ${schema.locationServiceAreas} a
    join ${schema.locations} l on l.id = a.location_id and l.active
    left join lateral (select name from ${schema.schools} sc where sc.location_id = l.id and sc.active order by sc.name limit 1) s on true
    where a.active and (
      a.pincode = ${pincode}
      or lower(a.city) = lower(${info.city})
      or lower(a.state) = lower(${info.state})
      or a.all_india
    )`)) as unknown as AreaRow[];

  const byLocation = new Map<string, CandidateLocation>();
  const best = new Map<string, number>(); // `${loc}:${mode}` -> specificity
  for (const r of rows) {
    // Mode-specific eligibility.
    if (
      r.mode === 'pickup' &&
      !(
        r.type === 'school_store' &&
        r.pickup_enabled &&
        r.city.toLowerCase() === info.city.toLowerCase()
      )
    )
      continue;
    if (r.mode === 'own_delivery' && !(r.local_delivery_enabled && r.specificity >= 3)) continue;

    let loc = byLocation.get(r.location_id);
    if (!loc) {
      loc = {
        locationId: r.location_id,
        code: r.code,
        name: r.name,
        type: r.type,
        city: r.city,
        schoolName: r.school_name,
        pickupHours: r.pickup_hours ?? {},
      };
      byLocation.set(r.location_id, loc);
    }
    const key = `${r.location_id}:${r.mode}`;
    const prev = best.get(key);
    if (prev !== undefined && prev >= r.specificity) continue;
    best.set(key, r.specificity);
    const eta = { etaMinDays: r.eta_min_days, etaMaxDays: r.eta_max_days };
    if (r.mode === 'pickup') loc.pickup = eta;
    else if (r.mode === 'own_delivery') loc.ownDelivery = eta;
    else loc.courier = eta;
  }

  const ctx: ServiceContext = {
    pincode,
    known: true,
    info,
    candidates: [...byLocation.values()].sort((a, b) => a.code.localeCompare(b.code)),
  };
  contextCache.set(pincode, ctx);
  return ctx;
}
