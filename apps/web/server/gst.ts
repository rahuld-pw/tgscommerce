import { istParts } from '@gk/core';

/** The month the GST page shows by default: last month in IST (the one usually being filed). */
export function defaultGstMonth(now = new Date()): string {
  const [y, m] = istParts(now).date.split('-').map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export function readGstParams(sp: Record<string, string | string[] | undefined>) {
  const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);
  const month = one(sp.month);
  return {
    month: month && /^\d{4}-\d{2}$/.test(month) ? month : defaultGstMonth(),
    gstin: one(sp.gstin) ?? null,
  };
}
