import { type Executor, schema, sql } from '@gk/db';
import {
  type GeoProvider,
  type GeocodeResult,
  type LatLng,
  isInIndia,
  isValidPoint,
} from '@gk/geo';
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
 * How far the nearest known pincode may be when reverse geocoding has no answer. Pincode areas in
 * cities are a few km across, so anything further is likely another town (D-121).
 */
export const NEAREST_PINCODE_MAX_KM = 10;

/**
 * Add a pincode the geocoder found but our table lacks, so the shopper sees their own area
 * rather than a neighbouring city's (D-121). Coordinates are rounded to ~1 km so a shopper's
 * exact position is never stored. Existing rows (imported data) are never changed.
 */
async function rememberGeocodedPincode(
  db: Executor,
  g: GeocodeResult & { pincode: string },
  point: LatLng,
): Promise<void> {
  const city = (g.city ?? '').trim();
  const state = (g.state ?? '').trim();
  if (!city || !state) return;
  const round = (n: number) => Math.round(n * 100) / 100;
  await db.execute(sql`
    insert into ${schema.pincodes} (pincode, city, district, state, lat, lng)
    values (${g.pincode}, ${city.slice(0, 80)}, ${city.slice(0, 80)}, ${state.slice(0, 80)},
      ${round(point.lat)}, ${round(point.lng)})
    on conflict (pincode) do nothing`);
}

/**
 * Turn a browser/device position into a pincode. Reverse geocoding first (a pincode we do not
 * know yet is added); without an answer, the nearest known pincode within
 * NEAREST_PINCODE_MAX_KM, else null so the shopper types their pincode.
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
    let info = await lookupPincode(db, geocoded.pincode);
    if (!info) {
      await rememberGeocodedPincode(db, { ...geocoded, pincode: geocoded.pincode }, point);
      info = await lookupPincode(db, geocoded.pincode);
    }
    if (info) return { ...info, source: 'geolocation' };
  }
  const near = await nearestPincode(db, point, NEAREST_PINCODE_MAX_KM);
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
