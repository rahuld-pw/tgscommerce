import type { PickupHours } from '@gk/db/schema';
import { addDaysIst, hhmmToMinutes, istParts, weekdayOf } from '../time';

export interface PickupReadiness {
  when: 'today' | 'tomorrow' | 'later';
  /** IST calendar date the order can be collected. */
  date: string;
}

/** Minimum time between order and collection (staff need to pick and pack). */
export const PICKUP_PREP_MINUTES = 60;

/**
 * When can an in-stock item be collected? Today if the store is open for at least
 * PICKUP_PREP_MINUTES more today, otherwise the next day with opening hours (within 7 days).
 * Returns null if the store has no pickup hours at all.
 */
export function pickupReadiness(hours: PickupHours, now: Date): PickupReadiness | null {
  const today = istParts(now);
  for (let offset = 0; offset < 8; offset++) {
    const date = addDaysIst(today.date, offset);
    const windows = hours[weekdayOf(date)] ?? [];
    for (const [open, close] of windows) {
      const closeMin = hhmmToMinutes(close);
      const openMin = hhmmToMinutes(open);
      if (closeMin <= openMin) continue;
      if (offset === 0 && today.minutes + PICKUP_PREP_MINUTES > closeMin) continue;
      return { when: offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : 'later', date };
    }
  }
  return null;
}
