import { useEffect, useSyncExternalStore } from 'react';
import { track } from './funnel';
import { api, call } from './api';

/**
 * Units in the cart per SKU, for the − n + steppers on product cards (D-110). Loaded from
 * `GET /cart/quantities` and replaced by the map `POST /cart/quick` returns. Never a price or a
 * stock figure: the server decides those.
 */
type Quantities = Record<string, number>;

let current: Quantities = {};
let loadedAt = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function setCartQuantities(next: Quantities) {
  current = next;
  loadedAt = Date.now();
  for (const l of listeners) l();
}

/** Fetch the counts again (after the cart changes elsewhere, e.g. on the cart tab). */
export function refreshCartQuantities(): Promise<void> {
  loading ??= call(api.GET('/cart/quantities'))
    .then((r) => setCartQuantities(r.quantities))
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });
  return loading;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useCartQuantity(skuId: string): number {
  // Load once, and again when the counts are over 30 s old.
  useEffect(() => {
    if (Date.now() - loadedAt > 30_000) void refreshCartQuantities();
  }, []);
  return useSyncExternalStore(subscribe, () => current[skuId] ?? 0);
}

/** Units in the whole cart, for the tab-bar badge. */
export function useCartCount(): number {
  useEffect(() => {
    if (Date.now() - loadedAt > 30_000) void refreshCartQuantities();
  }, []);
  return useSyncExternalStore(subscribe, () =>
    Object.values(current).reduce((sum, n) => sum + n, 0),
  );
}

/** One unit more or fewer; the server picks delivery or pickup and re-checks availability. */
export async function quickCart(
  skuId: string,
  op: 'add' | 'remove',
  pincode: string | null,
  prefer: 'delivery' | 'pickup' = 'delivery',
) {
  const r = await call(api.POST('/cart/quick', { body: { skuId, op, pincode, prefer } }));
  setCartQuantities(r.quantities);
  if (op === 'add') track('cart');
}
