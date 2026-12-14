/** Business timezone helpers (all business rules are evaluated in Asia/Kolkata). */
export const BUSINESS_TZ = 'Asia/Kolkata';
const IST_OFFSET_MIN = 330; // IST has no DST

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
const WEEKDAYS: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export interface IstParts {
  date: string; // YYYY-MM-DD
  weekday: Weekday;
  minutes: number; // minutes since IST midnight
}

export function istParts(at: Date): IstParts {
  const shifted = new Date(at.getTime() + IST_OFFSET_MIN * 60_000);
  return {
    date: shifted.toISOString().slice(0, 10),
    weekday: WEEKDAYS[shifted.getUTCDay()]!,
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  };
}

/** Calendar date `days` after an IST date string. */
export function addDaysIst(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayOf(date: string): Weekday {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
}

/** UTC instant of IST midnight for a calendar date. */
export function istMidnight(date: string): Date {
  return new Date(`${date}T00:00:00+05:30`);
}

export const hhmmToMinutes = (s: string): number => {
  const [h, m] = s.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
