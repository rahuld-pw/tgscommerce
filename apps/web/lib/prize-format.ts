import type { PrizeView } from '@gk/core';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const P = t.discover.prizes;

/** "₹50 off" / "5% off" / no prize, from the server's prize. */
export function prizeTitle(p: Pick<PrizeView, 'kind' | 'value' | 'label'>): string {
  if (p.kind === 'flat') return format(P.prizeFlat, { amount: Math.round(p.value / 100) });
  if (p.kind === 'percent') return format(P.prizePercent, { pct: p.value / 100 });
  return p.label;
}

export function prizeTerms(p: PrizeView): string | null {
  if (!p.endsAt) return null;
  const date = new Date(p.endsAt).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });
  return p.minOrderPaise > 0
    ? format(P.validTill, { date, min: formatInr(p.minOrderPaise) })
    : format(P.validTillAny, { date });
}
