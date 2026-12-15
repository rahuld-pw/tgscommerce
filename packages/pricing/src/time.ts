/**
 * Business time helpers for pricing. Offers and coupons are stored as UTC instants; the admin
 * enters and customers read them in Asia/Kolkata (IST has no DST, always UTC+05:30).
 */
const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** IST calendar date (YYYY-MM-DD) of an instant. */
export function istDate(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** IST wall-clock `YYYY-MM-DDTHH:mm` of an instant (for datetime-local inputs). */
export function istDateTime(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16);
}

/** Instant of an IST wall-clock time. Accepts `YYYY-MM-DD` (midnight) or `YYYY-MM-DDTHH:mm[:ss]`. */
export function fromIst(local: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(local.trim());
  if (!m) throw new RangeError(`not an IST date/time: ${local}`);
  const [, y, mo, d, h = '00', mi = '00', s = '00'] = m;
  const date = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}+05:30`);
  if (Number.isNaN(date.getTime()) || istDateTime(date).slice(0, 10) !== `${y}-${mo}-${d}`)
    throw new RangeError(`not an IST date/time: ${local}`);
  return date;
}

/** IST calendar date `days` after `date`. */
export function addIstDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

export interface TimeLeft {
  totalMs: number;
  days: number;
  hours: number;
  minutes: number;
}

/** Time until `endsAt` (null when open-ended or already past). */
export function timeLeft(endsAt: Date | null, now: Date): TimeLeft | null {
  if (!endsAt) return null;
  const totalMs = endsAt.getTime() - now.getTime();
  if (totalMs <= 0) return null;
  const totalMin = Math.floor(totalMs / 60_000);
  return {
    totalMs,
    days: Math.floor(totalMin / 1440),
    hours: Math.floor((totalMin % 1440) / 60),
    minutes: totalMin % 60,
  };
}
