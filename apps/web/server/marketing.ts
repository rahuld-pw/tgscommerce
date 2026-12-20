import 'server-only';
import { activePopups, homeMarketing, TtlCache } from '@gk/core';
import { db } from './db';

/**
 * Marketing reads are the same for every visitor (per pincode / audience), so they are cached
 * in-process for 30 s. Admin saves clear this instance's cache; other instances catch up
 * within 30 s (D-108).
 */
const homeCache = new TtlCache<string, Promise<Awaited<ReturnType<typeof homeMarketing>>>>(
  30_000,
  500,
);
const popupCache = new TtlCache<string, Promise<Awaited<ReturnType<typeof activePopups>>>>(
  30_000,
  4,
);

export function marketingChanged() {
  homeCache.clear();
  popupCache.clear();
}

export function cachedHomeMarketing(pincode: string | null) {
  const key = pincode ?? '-';
  let hit = homeCache.get(key);
  if (!hit) {
    hit = homeMarketing(db(), { pincode });
    hit.catch(() => homeCache.delete(key));
    homeCache.set(key, hit);
  }
  return hit;
}

export function cachedPopups(signedIn: boolean) {
  const key = signedIn ? 'customers' : 'guests';
  let hit = popupCache.get(key);
  if (!hit) {
    hit = activePopups(db(), { signedIn });
    hit.catch(() => popupCache.delete(key));
    popupCache.set(key, hit);
  }
  return hit;
}
