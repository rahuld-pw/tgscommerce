import { type Executor, schema, sql } from '@gk/db';
import { type GeoProvider, type LatLng, isInIndia, isValidPoint } from '@gk/geo';
import { invalid } from '../errors';
import { lookupPincode, type PincodeInfo } from './context';

export type LocationSource = 'geolocation' | 'pincode' | 'address' | 'nearest';

export interface ResolvedLocation extends PincodeInfo {
  source: LocationSource;
}

/** Nearest known pincode with coordinates (fallback when reverse geocoding has no answer). */
export async function nearestPincode(
  db: Executor,
  p: LatLng,
  maxKm = 25,
): Promise<(PincodeInfo & { distanceKm: number }) | null> {
  const rows = await db.execute<Record<string, unknown>>(sql`
    select pincode, city, district, state, lat, lng,
      6371.0088 * 2 * asin(sqrt(
        power(sin(radians(lat - ${p.lat}) / 2), 2) +
        cos(radians(${p.lat})) * cos(radians(lat)) * power(sin(radians(lng - ${p.lng}) / 2), 2)
      )) as distance_km
    from ${schema.pincodes}
    where lat is not null and lng is not null
      and lat between ${p.lat - 1} and ${p.lat + 1} and lng between ${p.lng - 1} and ${p.lng + 1}
    order by distance_km asc
    limit 1`);
  const r = rows[0] as unknown as (PincodeInfo & { distance_km: number }) | undefined;
  if (!r || r.distance_km > maxKm) return null;
  return {
    pincode: r.pincode,
    city: r.city,
    district: r.district,
    state: r.state,
    lat: r.lat,
    lng: r.lng,
    distanceKm: Number(r.distance_km),
  };
}

/**
 * Turn a browser/device position into a pincode we know. Reverse geocoding first; if the
 * provider has no answer or returns a pincode missing from our table, use the nearest known one.
 */
export async function resolveLocationFromPoint(
  db: Executor,
  geo: GeoProvider,
  point: LatLng,
): Promise<ResolvedLocation | null> {
  if (!isValidPoint(point)) throw invalid('invalid coordinates');
  if (!isInIndia(point)) return null;
  const geocoded = await geo.reverseGeocode(point);
  if (geocoded?.pincode) {
    const info = await lookupPincode(db, geocoded.pincode);
    if (info) return { ...info, source: 'geolocation' };
  }
  const near = await nearestPincode(db, point);
  if (!near) return null;
  const { distanceKm: _d, ...info } = near;
  return { ...info, source: 'nearest' };
}

export async function resolveLocationFromPincode(
  db: Executor,
  pincode: string,
): Promise<ResolvedLocation | null> {
  if (!/^[1-9]\d{5}$/.test(pincode)) throw invalid('invalid pincode');
  const info = await lookupPincode(db, pincode);
  return info ? { ...info, source: 'pincode' } : null;
}
