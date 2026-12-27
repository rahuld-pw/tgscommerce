import 'server-only';
import { getSeason, seasonView, type SeasonView } from '@gk/core';
import { db } from './db';

let cache: { at: number; value: Awaited<ReturnType<typeof getSeason>> } | null = null;

/** Banner for now, from the season setting (cached 30 s; D-191). */
export async function currentSeason(now = new Date()): Promise<SeasonView | null> {
  if (!cache || Date.now() - cache.at > 30_000)
    cache = { at: Date.now(), value: await getSeason(db()) };
  return seasonView(cache.value, now);
}

export function seasonChanged() {
  cache = null;
}
