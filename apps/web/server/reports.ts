import 'server-only';
import {
  type AdminContext,
  couponReport,
  deadStock,
  defaultRange,
  demandForecast,
  listCompletion,
  ownBrandMargin,
  pickupNoShows,
  stockOuts,
  fulfilmentSla,
  offerReport,
  refundsSummary,
  type Report,
  SALES_GROUPS,
  type SalesGroup,
  salesReport,
  stockValuation,
  storePerformance,
  agentPerformance,
} from '@gk/core';

export const REPORT_KINDS = [
  'sales',
  'offers',
  'coupons',
  'refunds',
  'stock',
  'dead',
  'sla',
  'forecast',
  'completion',
  'noshow',
  'stockouts',
  'ownbrand',
  'storeperf',
  'agentperf',
] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export interface ReportParams {
  kind: ReportKind;
  from: string;
  to: string;
  group: SalesGroup;
  locationId: string | null;
  days: number;
  /** Forecast (D-136): expected growth over last year, in %. */
  growth: number;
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
    growth: Number.isFinite(Number(one('growth'))) && one('growth') ? Number(one('growth')) : 10,
  };
}

export function reportQuery(p: ReportParams): string {
  const q = new URLSearchParams({ kind: p.kind, from: p.from, to: p.to });
  if (p.kind === 'sales') q.set('group', p.group);
  if (p.locationId && WITH_LOCATION.includes(p.kind)) q.set('location', p.locationId);
  if (p.kind === 'dead') q.set('days', String(p.days));
  if (p.kind === 'forecast') q.set('growth', String(p.growth));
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
    case 'forecast': {
      // The window is the chosen dates, compared with the same dates last year.
      const days = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000) + 1;
      return demandForecast(ctx, {
        from: p.from,
        days: Math.min(180, Math.max(7, days)),
        growthPct: p.growth,
        locationId: p.locationId,
      });
    }
    case 'completion':
      return listCompletion(ctx, range);
    case 'noshow':
      return pickupNoShows(ctx, range);
    case 'stockouts':
      return stockOuts(ctx, range);
    case 'ownbrand':
      return ownBrandMargin(ctx, range);
    case 'storeperf':
      return storePerformance(ctx, range, { locationId: p.locationId });
    case 'agentperf':
      return agentPerformance(ctx, range, { locationId: p.locationId });
  }
}

/** Reports with a location filter. */
export const WITH_LOCATION: ReportKind[] = [
  'sales',
  'stock',
  'dead',
  'forecast',
  'storeperf',
  'agentperf',
];

/** Reports that ignore the date range. */
export const UNDATED: ReportKind[] = ['stock', 'dead'];
