import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { lookupPincode, pickupStoresNear, TtlCache } from '@gk/core';
import { schema, sql } from '@gk/db';
import { ipLocationHint, type IpHint } from '@gk/geo';
import { currentUser } from './auth';
import { db } from './db';

export const LOCATION_COOKIE = 'gk_loc';
const MAX_AGE = 60 * 60 * 24 * 180;

export type LocationSource = 'geolocation' | 'pincode' | 'address' | 'nearest';
export interface ShopperLocation {
  pincode: string;
  city: string;
  state: string;
  source: LocationSource;
}

const SOURCES: LocationSource[] = ['geolocation', 'pincode', 'address', 'nearest'];
const known = new TtlCache<string, { city: string; state: string } | null>(10 * 60_000, 5000);

async function knownPincode(pincode: string) {
  if (!/^[1-9]\d{5}$/.test(pincode)) return null;
  const hit = known.get(pincode);
  if (hit !== undefined) return hit;
  const info = await lookupPincode(db(), pincode);
  const v = info ? { city: info.city, state: info.state } : null;
  known.set(pincode, v);
  return v;
}

/** Cookie format: `<pincode>.<source>`; city/state are re-read from our table, never trusted. */
function parseCookie(v: string | undefined): { pincode: string; source: LocationSource } | null {
  if (!v) return null;
  const [pincode, source] = v.split('.');
  if (!pincode || !SOURCES.includes(source as LocationSource)) return null;
  return { pincode, source: source as LocationSource };
}

/**
 * The shopper's delivery location: the chosen pincode (cookie), else the signed-in customer's
 * default address. Never IP-based (SPEC §4: IP only prefills the modal).
 */
export const currentLocation = cache(async (): Promise<ShopperLocation | null> => {
  const jar = await cookies();
  const c = parseCookie(jar.get(LOCATION_COOKIE)?.value);
  if (c) {
    const info = await knownPincode(c.pincode);
    if (info) return { pincode: c.pincode, ...info, source: c.source };
  }
  const user = await currentUser();
  if (!user) return null;
  const [addr] = (await db().execute(sql`
    select a.pincode from ${schema.addresses} a join ${schema.profiles} p on p.default_address_id = a.id
    where p.id = ${user.userId} limit 1`)) as unknown as { pincode: string }[];
  if (!addr) return null;
  const info = await knownPincode(addr.pincode);
  return info ? { pincode: addr.pincode, ...info, source: 'address' } : null;
});

export async function setLocationCookie(pincode: string, source: LocationSource) {
  (await cookies()).set(LOCATION_COOKIE, `${pincode}.${source}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE,
  });
}

export const SHOP_MODE_COOKIE = 'gk_mode';
export type ShopMode = 'delivery' | 'pickup';

const pickupCity = new TtlCache<string, Promise<boolean>>(60_000, 5000);
/** True when a store at (or serving) this pincode runs store pickup; cached 60 s. */
export function hasPickupStore(pincode: string): Promise<boolean> {
  let hit = pickupCity.get(pincode);
  if (!hit) {
    hit = pickupStoresNear(db(), pincode).then((s) => s.length > 0);
    hit.catch(() => pickupCity.delete(pincode));
    pickupCity.set(pincode, hit);
  }
  return hit;
}

/**
 * The shopper's choice: collect from a store in their city or home delivery. Until they choose
 * (cookie `gk_mode`), store pickup comes first wherever their city has a pickup store (D-125).
 */
export const shopMode = cache(async (): Promise<ShopMode> => {
  const v = (await cookies()).get(SHOP_MODE_COOKIE)?.value;
  if (v === 'pickup' || v === 'delivery') return v;
  const loc = await currentLocation();
  return loc && (await hasPickupStore(loc.pincode).catch(() => false)) ? 'pickup' : 'delivery';
});

export async function setShopModeCookie(mode: ShopMode) {
  // Both choices are kept: no cookie means "not chosen yet" (pickup first where possible).
  (await cookies()).set(SHOP_MODE_COOKIE, mode, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE,
  });
}

export async function clearLocationCookie() {
  (await cookies()).delete(LOCATION_COOKIE);
}

/** Prefill for the pincode modal only. */
export async function ipHint(): Promise<IpHint | null> {
  const h = await headers();
  return ipLocationHint((n) => h.get(n));
}

/** For API routes: `?pincode=` wins, then the location cookie / default address. */
export async function requestPincode(url: URL): Promise<string | null> {
  const q = url.searchParams.get('pincode');
  if (q && /^[1-9]\d{5}$/.test(q)) return q;
  return (await currentLocation())?.pincode ?? null;
}
