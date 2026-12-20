'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * Units in the cart per SKU, for the steppers on product cards (D-110). The header seeds it from
 * the server on every render (navigation, router.refresh); quick add / remove replace it with the
 * map the server returns. Nothing here is a price or a stock figure.
 */
type Quantities = Record<string, number>;

let current: Quantities = {};
const listeners = new Set<() => void>();

export function setCartQuantities(next: Quantities) {
  current = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useCartQuantity(skuId: string): number {
  return useSyncExternalStore(
    subscribe,
    () => current[skuId] ?? 0,
    () => 0,
  );
}

export function CartQuantitiesSeed({ quantities }: { quantities: Quantities }) {
  const key = JSON.stringify(quantities);
  useEffect(() => setCartQuantities(JSON.parse(key) as Quantities), [key]);
  return null;
}
