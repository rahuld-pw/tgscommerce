import { type Executor, sql } from '@gk/db';
import Papa from 'papaparse';

/**
 * India Post "All India Pincode Directory" (data.gov.in) → `pincodes`.
 * Columns used: OfficeName, Pincode, OfficeType, Delivery, District, StateName, Latitude, Longitude.
 * The file has one row per post office; we keep one row per pincode.
 */

/** District names in the directory → the city name customers and service areas use. */
export const DISTRICT_CITY_ALIASES: Record<string, string> = {
  bangalore: 'Bengaluru',
  'bangalore urban': 'Bengaluru',
  'bengaluru urban': 'Bengaluru',
  bengaluru: 'Bengaluru',
  'bangalore rural': 'Bengaluru Rural',
  mysore: 'Mysuru',
  mysuru: 'Mysuru',
  mangalore: 'Mangaluru',
  'dakshina kannada': 'Mangaluru',
  belgaum: 'Belagavi',
  gulbarga: 'Kalaburagi',
  hubli: 'Hubballi',
  dharwad: 'Hubballi-Dharwad',
  shimoga: 'Shivamogga',
  tumkur: 'Tumakuru',
  chennai: 'Chennai',
  hyderabad: 'Hyderabad',
  mumbai: 'Mumbai',
  'mumbai suburban': 'Mumbai',
  'central delhi': 'New Delhi',
  'new delhi': 'New Delhi',
  'south delhi': 'New Delhi',
  'north delhi': 'New Delhi',
  'east delhi': 'New Delhi',
  'west delhi': 'New Delhi',
  kolkata: 'Kolkata',
  pune: 'Pune',
  gurgaon: 'Gurugram',
};

const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());

export function cityForDistrict(district: string): string {
  const key = district.toLowerCase().replace(/\s+/g, ' ').trim();
  return DISTRICT_CITY_ALIASES[key] ?? titleCase(district);
}

export interface PincodeRow {
  pincode: string;
  officeName: string | null;
  city: string;
  district: string;
  state: string;
  lat: number | null;
  lng: number | null;
}

const num = (v: string | undefined) => {
  const n = Number(v);
  return v && v.trim() !== '' && v.trim().toUpperCase() !== 'NA' && Number.isFinite(n) ? n : null;
};
const inIndia = (lat: number | null, lng: number | null) =>
  lat !== null && lng !== null && lat >= 6 && lat <= 37.5 && lng >= 68 && lng <= 97.5;

/** Office preference for the pincode's display name: head office, then sub office, then branch; delivery offices first. */
const officeRank = (type: string, delivery: string) =>
  (type.toUpperCase().startsWith('H') ? 0 : type.toUpperCase().startsWith('S') ? 1 : 2) +
  (delivery.toLowerCase().startsWith('deliv') ? 0 : 3);

/** Aggregate the directory into one row per pincode (centroid of offices with valid coordinates). */
export function parsePincodeDirectory(text: string): { rows: PincodeRow[]; skipped: number } {
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/[^a-z]/g, ''),
  });
  type Acc = PincodeRow & { rank: number; latSum: number; lngSum: number; n: number };
  const byPin = new Map<string, Acc>();
  let skipped = 0;
  for (const r of res.data) {
    const pincode = (r.pincode ?? '').trim();
    const cityCol = (r.city ?? '').trim();
    const district = (r.district ?? r.districtname ?? '').trim() || cityCol;
    const state = (r.statename ?? r.state ?? '').trim();
    if (!/^[1-9]\d{5}$/.test(pincode) || !district || !state) {
      skipped++;
      continue;
    }
    const lat = num(r.latitude ?? r.lat);
    const lng = num(r.longitude ?? r.lng);
    const rank = officeRank(r.officetype ?? '', r.delivery ?? r.deliverystatus ?? '');
    const office = (r.officename ?? '').trim() || null;
    let acc = byPin.get(pincode);
    if (!acc) {
      acc = {
        pincode,
        officeName: office,
        city: cityCol || cityForDistrict(district),
        district: titleCase(district),
        state: titleCase(state),
        lat: null,
        lng: null,
        rank,
        latSum: 0,
        lngSum: 0,
        n: 0,
      };
      byPin.set(pincode, acc);
    } else if (rank < acc.rank) {
      Object.assign(acc, {
        rank,
        officeName: office,
        city: cityCol || cityForDistrict(district),
        district: titleCase(district),
        state: titleCase(state),
      });
    }
    if (inIndia(lat, lng)) {
      acc.latSum += lat!;
      acc.lngSum += lng!;
      acc.n++;
    }
  }
  const rows = [...byPin.values()]
    .map(({ rank: _r, latSum, lngSum, n, ...row }) => ({
      ...row,
      lat: n ? Math.round((latSum / n) * 1e6) / 1e6 : null,
      lng: n ? Math.round((lngSum / n) * 1e6) / 1e6 : null,
    }))
    .sort((a, b) => a.pincode.localeCompare(b.pincode));
  return { rows, skipped };
}

/**
 * Upsert pincodes in batches. Existing coordinates are kept when the file has none
 * (the directory has gaps). Run as the owner role (reference data, not user data).
 */
export async function upsertPincodes(
  db: Executor,
  rows: PincodeRow[],
  batchSize = 1000,
): Promise<number> {
  let n = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    await db.execute(sql`
      insert into pincodes (pincode, office_name, city, district, state, lat, lng)
      select * from jsonb_to_recordset(${JSON.stringify(batch.map((r) => ({ pincode: r.pincode, office_name: r.officeName, city: r.city, district: r.district, state: r.state, lat: r.lat, lng: r.lng })))}::jsonb)
        as x(pincode text, office_name text, city text, district text, state text, lat double precision, lng double precision)
      on conflict (pincode) do update set
        office_name = excluded.office_name, city = excluded.city, district = excluded.district, state = excluded.state,
        lat = coalesce(excluded.lat, pincodes.lat), lng = coalesce(excluded.lng, pincodes.lng)`);
    n += batch.length;
  }
  return n;
}
