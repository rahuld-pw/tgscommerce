import { type Executor, schema, sql } from '@gk/db';
import type { PickupHours } from '@gk/db/schema';
import { listProducts, type ProductCard } from '../catalog/queries';
import { hhmmToMinutes, istParts } from '../time';

/** Public store pages (D-188): address, hours, map, today's queue and what is in stock. */

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];

export interface PublicStore {
  slug: string;
  code: string;
  name: string;
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  hours: { day: Day; ranges: [string, string][] }[];
  schools: { name: string; slug: string }[];
}

export interface OpenState {
  open: boolean;
  /** Today's ranges, e.g. [["09:00","17:00"]]; empty when closed all day. */
  today: [string, string][];
  /** "HH:MM" it closes (when open) or next opens today (when closed but opens later). */
  until: string | null;
  /** Next day it opens, when closed for the rest of today. */
  nextDay: Day | null;
}

export const storeSlug = (code: string) => code.toLowerCase();

/** Pure: is the store open at `now` (IST), and when it closes or opens next. */
export function openState(hours: PickupHours, now: Date): OpenState {
  const { weekday, minutes } = istParts(now);
  const today = (hours[weekday as Day] ?? []) as [string, string][];
  for (const [a, b] of today) {
    if (minutes >= hhmmToMinutes(a) && minutes < hhmmToMinutes(b))
      return { open: true, today, until: b, nextDay: null };
  }
  const later = today.find(([a]) => hhmmToMinutes(a) > minutes);
  if (later) return { open: false, today, until: later[0], nextDay: null };
  const i = DAYS.indexOf(weekday as Day);
  for (let k = 1; k <= 7; k++) {
    const d = DAYS[(i + k) % 7]!;
    if ((hours[d] ?? []).length) return { open: false, today, until: null, nextDay: d };
  }
  return { open: false, today, until: null, nextDay: null };
}

type Row = {
  id: string;
  code: string;
  name: string;
  address_line: string;
  city: string;
  state: string;
  pincode: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  pickup_hours: PickupHours;
  schools: { name: string; slug: string }[] | null;
};

const toStore = (r: Row): PublicStore => ({
  slug: storeSlug(r.code),
  code: r.code,
  name: r.name,
  addressLine: r.address_line,
  city: r.city,
  state: r.state,
  pincode: r.pincode,
  phone: r.phone,
  lat: r.lat === null ? null : Number(r.lat),
  lng: r.lng === null ? null : Number(r.lng),
  hours: DAYS.map((day) => ({ day, ranges: (r.pickup_hours?.[day] ?? []) as [string, string][] })),
  schools: r.schools ?? [],
});

const storeSelect = sql`
  select l.id, l.code, l.name, l.address_line, l.city, l.state, l.pincode, l.phone, l.lat, l.lng,
    l.pickup_hours,
    (select json_agg(json_build_object('name', s.name, 'slug', s.slug) order by s.name)
       from ${schema.schools} s where s.location_id = l.id and s.active) as schools
  from ${schema.locations} l
  where l.active and l.type = 'school_store' and l.pickup_enabled`;

/** Every store a shopper can visit, by city then name. */
export async function publicStores(db: Executor): Promise<PublicStore[]> {
  const rows = (await db.execute(sql`${storeSelect} order by l.city, l.name`)) as unknown as Row[];
  return rows.map(toStore);
}

export interface StorePage {
  store: PublicStore;
  open: OpenState;
  /** People waiting at the pickup desk right now (queue tokens). */
  queueWaiting: number;
  /** In-stock products at this store, priced by the server. */
  inStock: ProductCard[];
}

export async function storePage(
  db: Executor,
  slug: string,
  opts: { now?: Date; limit?: number } = {},
): Promise<StorePage | null> {
  const now = opts.now ?? new Date();
  const rows = (await db.execute(
    sql`${storeSelect} and lower(l.code) = ${slug.toLowerCase()} limit 1`,
  )) as unknown as Row[];
  const r = rows[0];
  if (!r) return null;
  const store = toStore(r);
  const [q] = (await db.execute(sql`
    select count(*)::int as n from ${schema.queueTokens}
    where location_id = ${r.id} and business_date = ${istParts(now).date}::date
      and status = 'waiting'`)) as unknown as { n: number }[];
  const ids = (await db.execute(sql`
    select p.id from ${schema.products} p
    where p.status = 'active' and p.type = 'standard' and exists (
      select 1 from ${schema.skus} k join ${schema.inventoryLevels} v on v.sku_id = k.id
      where k.product_id = p.id and k.active and v.location_id = ${r.id} and v.on_hand - v.reserved > 0)
    order by p.rating_count desc, p.name limit ${opts.limit ?? 12}`)) as unknown as {
    id: string;
  }[];
  const inStock = ids.length
    ? (
        await listProducts(
          db,
          { ids: ids.map((x) => x.id), pageSize: ids.length },
          { pincode: store.pincode, now },
        )
      ).items
    : [];
  return { store, open: openState(r.pickup_hours ?? {}, now), queueWaiting: q?.n ?? 0, inStock };
}
