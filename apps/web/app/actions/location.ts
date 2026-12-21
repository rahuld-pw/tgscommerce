'use server';

import { revalidatePath } from 'next/cache';
import { DomainError, resolveLocationFromPincode, resolveLocationFromPoint } from '@gk/core';
import { rateLimit } from '@gk/db';
import { pincodeSchema } from '@gk/validators';
import { clientInfo } from '@/server/auth';
import { db } from '@/server/db';
import { clearLocationCookie, setLocationCookie, setShopModeCookie } from '@/server/location';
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

/** Switch between home delivery and collecting from a store in the shopper's city. */
export async function setShopModeAction(mode: 'delivery' | 'pickup'): Promise<void> {
  await setShopModeCookie(mode === 'pickup' ? 'pickup' : 'delivery');
  revalidatePath('/', 'layout');
}
