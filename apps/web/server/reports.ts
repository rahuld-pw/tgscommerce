import 'server-only';
import {
  type AdminContext,
  couponReport,
  deadStock,
  defaultRange,
  fulfilmentSla,
  offerReport,
  refundsSummary,
  type Report,
  SALES_GROUPS,
  type SalesGroup,
  salesReport,
  stockValuation,
} from '@gk/core';

export const REPORT_KINDS = [
  'sales',
  'offers',
  'coupons',
  'refunds',
  'stock',
  'dead',
  'sla',
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportParams {
  kind: ReportKind;
  from: string;
  to: string;
  group: SalesGroup;
  locationId: string | null;
  days: number;
}

const UUID = /^[0-9a-f-]{36}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Read report parameters from a query string (page or CSV route); bad values fall back. */
export function readReportParams(sp: Record<string, string | string[] | undefined>): ReportParams {
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  const def = defaultRange();
  const kind = (REPORT_KINDS as readonly string[]).includes(one('kind') ?? '')
    ? (one('kind') as ReportKind)
    : 'sales';
  const group = (SALES_GROUPS as readonly string[]).includes(one('group') ?? '')
    ? (one('group') as SalesGroup)
    : 'day';
  const loc = one('location');
  const days = Number(one('days'));
  return {
    kind,
    from: DATE.test(one('from') ?? '') ? one('from')! : def.from,
    to: DATE.test(one('to') ?? '') ? one('to')! : def.to,
    group,
    locationId: loc && UUID.test(loc) ? loc : null,
    days: Number.isInteger(days) && days >= 1 && days <= 730 ? days : 90,
  };
}

export function reportQuery(p: ReportParams): string {
  const q = new URLSearchParams({ kind: p.kind, from: p.from, to: p.to });
  if (p.kind === 'sales') q.set('group', p.group);
  if (p.locationId && ['sales', 'stock', 'dead'].includes(p.kind)) q.set('location', p.locationId);
  if (p.kind === 'dead') q.set('days', String(p.days));
  return q.toString();
}

export function loadReport(ctx: AdminContext, p: ReportParams): Promise<Report> {
  const range = { from: p.from, to: p.to };
  switch (p.kind) {
    case 'sales':
      return salesReport(ctx, range, p.group, { locationId: p.locationId });
    case 'offers':
      return offerReport(ctx, range);
    case 'coupons':
      return couponReport(ctx, range);
    case 'refunds':
      return refundsSummary(ctx, range);
    case 'stock':
      return stockValuation(ctx, { locationId: p.locationId });
    case 'dead':
      return deadStock(ctx, { days: p.days, locationId: p.locationId });
    case 'sla':
      return fulfilmentSla(ctx, range);
  }
}

/** Reports that ignore the date range. */
export const UNDATED: ReportKind[] = ['stock', 'dead'];
