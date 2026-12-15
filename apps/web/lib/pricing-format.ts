import { formatInr, timeLeft } from '@gk/pricing';
import { format, t } from './i18n';

/** Offer label + countdown. Within 3 days: "Ends in 1d 4h"; otherwise the admin's label. */
export function offerEndsText(endsAt: string | null, now: Date): string | null {
  if (!endsAt) return null;
  const left = timeLeft(new Date(endsAt), now);
  if (!left || left.days >= 3) return null;
  if (left.days > 0) return format(t.pricing.endsInDays, { d: left.days, h: left.hours });
  if (left.hours > 0) return format(t.pricing.endsInHours, { h: left.hours, m: left.minutes });
  return format(t.pricing.endsInMinutes, { m: Math.max(1, left.minutes) });
}

export interface CouponProblemLike {
  code: keyof typeof t.pricing.couponErrors;
  minOrderPaise?: number | null;
  startsAt?: Date | string | null;
}

export function couponMessage(p: CouponProblemLike): string {
  const tpl = t.pricing.couponErrors[p.code];
  return format(tpl, {
    amount: formatInr(p.minOrderPaise ?? 0),
    date: p.startsAt
      ? new Intl.DateTimeFormat('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        }).format(new Date(p.startsAt))
      : '',
  });
}

/** "31 Jan 2027, 11:59 pm" in IST. */
export function istText(d: Date | string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(d));
}
