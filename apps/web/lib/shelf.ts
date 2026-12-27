'use client';

import { useEffect, useState } from 'react';

/**
 * Browser-only lists (D-187): recently viewed products and the compare list. Only slugs and
 * names are kept on the device; prices always come from the server when shown.
 */
export interface ShelfItem {
  id: string;
  slug: string;
  name: string;
}

const KEYS = { recent: 'gk_recent_products', compare: 'gk_compare' } as const;
export const COMPARE_MAX = 3;
const EVENT = 'gk:shelf';

function read(kind: keyof typeof KEYS): ShelfItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEYS[kind]) ?? '[]') as unknown;
    return Array.isArray(v)
      ? v.filter(
          (x): x is ShelfItem =>
            !!x &&
            typeof x === 'object' &&
            typeof (x as ShelfItem).slug === 'string' &&
            typeof (x as ShelfItem).id === 'string',
        )
      : [];
  } catch {
    return [];
  }
}
function write(kind: keyof typeof KEYS, items: ShelfItem[]) {
  try {
    localStorage.setItem(KEYS[kind], JSON.stringify(items));
  } catch {
    // Private mode: the list just is not kept.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function rememberViewed(item: ShelfItem) {
  write('recent', [item, ...read('recent').filter((x) => x.id !== item.id)].slice(0, 12));
}
export function clearViewed() {
  write('recent', []);
}

/** Add or remove; returns false when the list is already full. */
export function toggleCompare(item: ShelfItem): boolean {
  const list = read('compare');
  if (list.some((x) => x.id === item.id)) {
    write(
      'compare',
      list.filter((x) => x.id !== item.id),
    );
    return true;
  }
  if (list.length >= COMPARE_MAX) return false;
  write('compare', [...list, item]);
  return true;
}
export function clearCompare() {
  write('compare', []);
}

/** The list, kept in step across tabs and components. Empty until mounted. */
export function useShelf(kind: keyof typeof KEYS): ShelfItem[] {
  const [items, setItems] = useState<ShelfItem[]>([]);
  useEffect(() => {
    const load = () => setItems(read(kind));
    load();
    window.addEventListener(EVENT, load);
    window.addEventListener('storage', load);
    return () => {
      window.removeEventListener(EVENT, load);
      window.removeEventListener('storage', load);
    };
  }, [kind]);
  return items;
}
