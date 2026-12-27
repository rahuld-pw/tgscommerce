import { useEffect, useState } from 'react';
import { kv } from './store';

/** Recently viewed products (D-187): slugs and names only; prices always come from the server. */
export interface RecentItem {
  slug: string;
  name: string;
  kit: boolean;
}

const MAX = 8;
let items: RecentItem[] | null = null;
const listeners = new Set<(v: RecentItem[]) => void>();

async function load(): Promise<RecentItem[]> {
  if (items) return items;
  try {
    const raw = await kv.get('recent_viewed');
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    items = Array.isArray(parsed)
      ? parsed.filter(
          (x): x is RecentItem => !!x && typeof x.slug === 'string' && typeof x.name === 'string',
        )
      : [];
  } catch {
    items = [];
  }
  return items;
}

/** Pure: put `item` first, drop its older copy, keep at most MAX. */
export function pushRecent(list: readonly RecentItem[], item: RecentItem): RecentItem[] {
  return [item, ...list.filter((x) => x.slug !== item.slug)].slice(0, MAX);
}

export async function rememberViewed(item: RecentItem) {
  items = pushRecent(await load(), { ...item, name: item.name.slice(0, 80) });
  listeners.forEach((l) => l(items!));
  await kv.set('recent_viewed', JSON.stringify(items));
}

export async function clearViewed() {
  items = [];
  listeners.forEach((l) => l([]));
  await kv.del('recent_viewed');
}

export function useRecent(): RecentItem[] {
  const [v, setV] = useState<RecentItem[]>(items ?? []);
  useEffect(() => {
    void load().then(setV);
    listeners.add(setV);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}
