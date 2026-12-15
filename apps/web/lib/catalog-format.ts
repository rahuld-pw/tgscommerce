import type { AvailabilityBadge } from '@gk/core';
import { formatInr } from '@gk/pricing';
import { format, t } from './i18n';

export { formatInr };

/** "Tue, 17 Dec" for an IST calendar date (YYYY-MM-DD). */
export function shortDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

export function discountPct(pricePaise: number, mrpPaise: number): number {
  if (mrpPaise <= 0 || pricePaise >= mrpPaise) return 0;
  return Math.floor(((mrpPaise - pricePaise) * 100) / mrpPaise);
}

export function etaText(min: number, max: number): string {
  if (max <= 1) return t.catalog.deliveryTomorrow;
  return min === max
    ? format(t.catalog.deliveryInExact, { n: max })
    : format(t.catalog.deliveryIn, { min, max });
}

export function badgeText(b: AvailabilityBadge): string {
  if (b.kind === 'delivery') return etaText(b.etaMinDays, b.etaMaxDays);
  if (b.when === 'today') return t.catalog.pickupToday;
  if (b.when === 'tomorrow') return t.catalog.pickupTomorrow;
  return format(t.catalog.pickupOn, { date: shortDate(b.date) });
}

export function readyText(when: 'today' | 'tomorrow' | 'later', date: string): string {
  return when === 'today'
    ? t.catalog.today
    : when === 'tomorrow'
      ? t.catalog.tomorrow
      : format(t.catalog.onDate, { date: shortDate(date) });
}
