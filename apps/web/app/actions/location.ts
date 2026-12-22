'use server';

import { revalidatePath } from 'next/cache';
import {
  DomainError,
  resolveLocationFromPincode,
  resolveLocationFromPoint,
  switchCartFulfilment,
} from '@gk/core';
import { rateLimit } from '@gk/db';
import { pincodeSchema } from '@gk/validators';
import { clientInfo } from '@/server/auth';
import { db } from '@/server/db';
import { cartOwner } from '@/server/cart';
import {
  clearLocationCookie,
  currentLocation,
  hasPickupStore,
  SHOP_MODE_COOKIE,
  setLocationCookie,
  setShopModeCookie,
} from '@/server/location';
import { cookies } from 'next/headers';
import { geo } from '@/server/services';

export type LocationActionResult =
  | { ok: true; pincode: string; city: string }
  | {
      ok: false;
      error: 'invalid_pincode' | 'unknown_pincode' | 'not_found' | 'rate_limited' | 'error';
    };

export async function setPincodeAction(raw: string): Promise<LocationActionResult> {
  const parsed = pincodeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: 'invalid_pincode' };
  const loc = await resolveLocationFromPincode(db(), parsed.data);
  if (!loc) return { ok: false, error: 'unknown_pincode' };
  await setLocationCookie(loc.pincode, 'pincode');
  await pickupFirst(loc.pincode);
  revalidatePath('/', 'layout');
  return { ok: true, pincode: loc.pincode, city: loc.city };
}

/** Called only after the user taps "Use my current location" (browser permission prompt). */
export async function setPointAction(lat: number, lng: number): Promise<LocationActionResult> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false, error: 'error' };
  const { ip } = await clientInfo();
  const rl = await rateLimit(db(), `geo:ip:${ip ?? 'unknown'}`, 30, 3600);
  if (!rl.allowed) return { ok: false, error: 'rate_limited' };
  try {
    const loc = await resolveLocationFromPoint(db(), await geo(), { lat, lng });
    if (!loc) return { ok: false, error: 'not_found' };
    await setLocationCookie(loc.pincode, loc.source);
    await pickupFirst(loc.pincode);
    revalidatePath('/', 'layout');
    return { ok: true, pincode: loc.pincode, city: loc.city };
  } catch (e) {
    return { ok: false, error: e instanceof DomainError ? 'not_found' : 'error' };
  }
}

export async function clearLocationAction(): Promise<void> {
  await clearLocationCookie();
  revalidatePath('/', 'layout');
}

/**
 * After a new location: unless the shopper chose home delivery, cart items a store in their
 * city has in stock move to store pickup (D-125). Never fails the location change.
 */
async function pickupFirst(pincode: string) {
  try {
    const chosen = (await cookies()).get(SHOP_MODE_COOKIE)?.value;
    if (chosen === 'delivery') return;
    if (chosen !== 'pickup' && !(await hasPickupStore(pincode))) return;
    const owner = await cartOwner();
    if (owner) await switchCartFulfilment(db(), owner, { to: 'pickup', pincode });
  } catch {
    // The cart is re-checked when viewed; the location is what matters here.
  }
}

/**
 * Switch between home delivery and collecting from a store in the shopper's city. The cart
 * follows: items move to the chosen way where they can (D-125).
 */
export async function setShopModeAction(mode: 'delivery' | 'pickup'): Promise<void> {
  const to = mode === 'pickup' ? 'pickup' : 'delivery';
  await setShopModeCookie(to);
  const loc = await currentLocation();
  const owner = await cartOwner();
  if (loc && owner)
    await switchCartFulfilment(db(), owner, { to, pincode: loc.pincode }).catch(() => null);
  revalidatePath('/', 'layout');
}
