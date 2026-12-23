import { schema, sql, type SQL } from '@gk/db';
import Papa from 'papaparse';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid } from '../errors';
import { addDaysIst, istMidnight, istParts } from '../time';

/**
 * Admin reports (SPEC §10, PLAN §F Phase 9). Every report is read-only, admin-only
 * (`reports.read`) and works on IST calendar dates. Definitions are in DECISIONS D-094.
 */
export type ColumnKind = 'text' | 'int' | 'paise' | 'pct' | 'hours' | 'minutes' | 'date';
export interface ReportColumn {
  key: string;
  kind: ColumnKind;
}
export type ReportValue = string | number | null;
export interface Report {
  columns: ReportColumn[];
  rows: Record<string, ReportValue>[];
  /** Sums of the int / paise columns (pct and hours are left out). */
  totals: Record<string, number>;
}

export interface DateRange {
  /** IST calendar dates, inclusive. */
  from: string;
  to: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_REPORT_DAYS = 366;

/** Validate a range and turn it into a half-open UTC interval. */
export function rangeBounds(r: DateRange): { start: string; end: string; days: number } {
  if (!DATE_RE.test(r.from) || !DATE_RE.test(r.to)) throw invalid('dates must be YYYY-MM-DD');
  const start = istMidnight(r.from);
  const end = istMidnight(addDaysIst(r.to, 1));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw invalid('bad date');
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  if (days < 1) throw invalid('"from" must not be after "to"');
  if (days > MAX_REPORT_DAYS) throw invalid(`at most ${MAX_REPORT_DAYS} days per report`);
  return { start: start.toISOString(), end: end.toISOString(), days };
}

/** The default range: the last 30 IST days including today. */
export function defaultRange(now = new Date()): DateRange {
  const today = istParts(now).date;
  return { from: addDaysIst(today, -29), to: today };
}

/** Rows → a typed report with totals (shared by the report modules). */
export function buildReport(columns: ReportColumn[], raw: Record<string, unknown>[]): Report {
  return build(columns, raw);
}

function build(columns: ReportColumn[], raw: Record<string, unknown>[]): Report {
  const rows = raw.map((r) => {
    const o: Record<string, ReportValue> = {};
    for (const c of columns) {
      const v = r[c.key];
      if (v === null || v === undefined) o[c.key] = null;
      else if (c.kind === 'text' || c.kind === 'date') o[c.key] = String(v);
      else o[c.key] = Number(v);
    }
    return o;
  });
  const totals: Record<string, number> = {};
  for (const c of columns)
    if (c.kind === 'int' || c.kind === 'paise')
      totals[c.key] = rows.reduce(
        (s, r) => s + (typeof r[c.key] === 'number' ? (r[c.key] as number) : 0),
        0,
      );
  return { columns, rows, totals };
}

async function run(ctx: AdminContext, q: SQL): Promise<Record<string, unknown>[]> {
  return (await ctx.db.execute(q)) as unknown as Record<string, unknown>[];
}

// ---------------------------------------------------------------- sales

export const SALES_GROUPS = ['day', 'location', 'category', 'school'] as const;
export type SalesGroup = (typeof SALES_GROUPS)[number];

const SALES_COLUMNS: ReportColumn[] = [
  { key: 'group', kind: 'text' },
  { key: 'orders', kind: 'int' },
  { key: 'units', kind: 'int' },
  { key: 'mrpValue', kind: 'paise' },
  { key: 'offerDiscount', kind: 'paise' },
  { key: 'couponDiscount', kind: 'paise' },
  { key: 'shipping', kind: 'paise' },
  { key: 'tax', kind: 'paise' },
  { key: 'netSales', kind: 'paise' },
  { key: 'orderValue', kind: 'paise' },
];

/**
 * Sales of order lines whose order was placed in the range (orders cancelled in full are left
 * out). Net sales = what the customer was charged for the goods after discounts (GST
 * included, shipping not); order value adds the line's share of shipping, so it sums to order
 * totals. Refunds are reported separately by `refundsSummary` (D-094).
 */
export async function salesReport(
  ctx: AdminContext,
  range: DateRange,
  group: SalesGroup,
  opts: { locationId?: string | null } = {},
): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const key: Record<SalesGroup, SQL> = {
    day: sql`to_char(o.placed_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`,
    location: sql`coalesce(l.name, 'Unknown')`,
    category: sql`coalesce(c.name, 'Unknown')`,
    school: sql`coalesce(sc.name, 'No school')`,
  };
  const rows = await run(
    ctx,
    sql`
    with lines as (
      select oi.*, o.placed_at,
             (select s.location_id from ${schema.shipmentItems} si
                join ${schema.shipments} s on s.id = si.shipment_id
               where si.order_item_id = oi.id limit 1) as location_id,
             coalesce(k.school_id,
                      (select min(ps.school_id::text)::uuid from ${schema.productSchools} ps
                        where ps.product_id = p.id
                       having count(*) = 1)) as school_id,
             p.category_id
        from ${schema.orderItems} oi
        join ${schema.orders} o on o.id = oi.order_id
        join ${schema.skus} sk on sk.id = oi.sku_id
        join ${schema.products} p on p.id = sk.product_id
        left join ${schema.kits} k on k.sku_id = oi.sku_id
       where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
         and o.status <> 'cancelled')
    select ${key[group]} as "group",
           count(distinct o.id)::int as orders,
           sum(x.quantity)::int as units,
           sum(x.mrp_paise::bigint * x.quantity)::bigint as "mrpValue",
           sum(x.offer_discount_paise)::bigint as "offerDiscount",
           sum(x.coupon_discount_paise)::bigint as "couponDiscount",
           sum(x.shipping_alloc_paise)::bigint as shipping,
           sum(x.cgst_paise + x.sgst_paise + x.igst_paise)::bigint as tax,
           sum(x.line_total_paise)::bigint as "netSales",
           sum(x.line_total_paise + x.shipping_alloc_paise)::bigint as "orderValue"
      from lines x
      join ${schema.orders} o on o.id = x.order_id
      left join ${schema.locations} l on l.id = x.location_id
      left join ${schema.categories} c on c.id = x.category_id
      left join ${schema.schools} sc on sc.id = x.school_id
     where ${opts.locationId ? sql`x.location_id = ${opts.locationId}` : sql`true`}
     group by 1
     order by ${group === 'day' ? sql`1` : sql`"netSales" desc, 1`}`,
  );
  return build(SALES_COLUMNS, rows);
}

/** Refunds processed in the range (money actually paid back), by reason. */
export async function refundsSummary(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx,
    sql`
    select f.reason as "group", count(*)::int as refunds, sum(f.amount_paise)::bigint as amount
      from ${schema.refunds} f
     where f.status = 'processed' and f.processed_at >= ${start}::timestamptz
       and f.processed_at < ${end}::timestamptz
     group by 1 order by amount desc`,
  );
  return build(
    [
      { key: 'group', kind: 'text' },
      { key: 'refunds', kind: 'int' },
      { key: 'amount', kind: 'paise' },
    ],
    rows,
  );
}

// ---------------------------------------------------------------- offers and coupons

/** Offer campaigns: discount given and sales made on lines that carried one of its tiers. */
export async function offerReport(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx,
    sql`
    select oc.name as campaign, coalesce(t.label, '') as tier,
           count(distinct o.id)::int as orders, sum(oi.quantity)::int as units,
           sum(oi.offer_discount_paise)::bigint as discount,
           sum(oi.line_total_paise)::bigint as "netSales"
      from ${schema.orderItems} oi
      join ${schema.orders} o on o.id = oi.order_id
      join ${schema.offerTiers} t on t.id = oi.offer_tier_id
      join ${schema.offerCampaigns} oc on oc.id = t.campaign_id
     where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
       and o.status <> 'cancelled'
     group by oc.name, t.id, t.label, t.starts_at
     order by oc.name, t.starts_at`,
  );
  return build(
    [
      { key: 'campaign', kind: 'text' },
      { key: 'tier', kind: 'text' },
      { key: 'orders', kind: 'int' },
      { key: 'units', kind: 'int' },
      { key: 'discount', kind: 'paise' },
      { key: 'netSales', kind: 'paise' },
    ],
    rows,
  );
}

/** Coupons used on orders placed in the range. */
export async function couponReport(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx,
    sql`
    select cp.code::text as code, count(*)::int as orders,
           count(distinct o.user_id)::int as customers,
           sum(o.coupon_discount_paise)::bigint as discount,
           sum(o.total_paise)::bigint as "orderValue",
           case when sum(o.subtotal_paise) > 0
                then round(100.0 * sum(o.coupon_discount_paise) / sum(o.subtotal_paise), 1) end
             as "discountPct"
      from ${schema.orders} o
      join ${schema.coupons} cp on cp.id = o.coupon_id
     where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
       and o.status <> 'cancelled'
     group by cp.code
     order by discount desc, code`,
  );
  return build(
    [
      { key: 'code', kind: 'text' },
      { key: 'orders', kind: 'int' },
      { key: 'customers', kind: 'int' },
      { key: 'discount', kind: 'paise' },
      { key: 'orderValue', kind: 'paise' },
      { key: 'discountPct', kind: 'pct' },
    ],
    rows,
  );
}

// ---------------------------------------------------------------- stock

/**
 * Stock on hand valued at moving-average cost and at today's selling price. Without a
 * location: one row per location; with one: one row per SKU there.
 */
export async function stockValuation(
  ctx: AdminContext,
  opts: { locationId?: string | null } = {},
): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  if (opts.locationId) {
    const rows = await run(
      ctx,
      sql`
      select sk.sku_code as "skuCode", sk.title, il.on_hand::int as "onHand",
             coalesce(c.avg_cost_paise, 0)::int as "unitCost",
             (il.on_hand::bigint * coalesce(c.avg_cost_paise, 0))::bigint as "costValue",
             (il.on_hand::bigint * sk.price_paise)::bigint as "retailValue"
        from ${schema.inventoryLevels} il
        join ${schema.skus} sk on sk.id = il.sku_id
        left join ${schema.skuLocationCosts} c on c.sku_id = il.sku_id and c.location_id = il.location_id
       where il.location_id = ${opts.locationId} and il.on_hand > 0
       order by "costValue" desc, sk.sku_code`,
    );
    return build(
      [
        { key: 'skuCode', kind: 'text' },
        { key: 'title', kind: 'text' },
        { key: 'onHand', kind: 'int' },
        { key: 'unitCost', kind: 'paise' },
        { key: 'costValue', kind: 'paise' },
        { key: 'retailValue', kind: 'paise' },
      ],
      rows,
    );
  }
  const rows = await run(
    ctx,
    sql`
    select l.name as location, l.id as "locationId",
           count(*) filter (where il.on_hand > 0)::int as skus,
           coalesce(sum(il.on_hand), 0)::int as "onHand",
           coalesce(sum(il.on_hand::bigint * coalesce(c.avg_cost_paise, 0)), 0)::bigint as "costValue",
           coalesce(sum(il.on_hand::bigint * sk.price_paise), 0)::bigint as "retailValue"
      from ${schema.locations} l
      left join ${schema.inventoryLevels} il on il.location_id = l.id and il.on_hand > 0
      left join ${schema.skus} sk on sk.id = il.sku_id
      left join ${schema.skuLocationCosts} c on c.sku_id = il.sku_id and c.location_id = il.location_id
     group by l.id, l.name
     order by "costValue" desc, l.name`,
  );
  return build(
    [
      { key: 'location', kind: 'text' },
      { key: 'locationId', kind: 'text' },
      { key: 'skus', kind: 'int' },
      { key: 'onHand', kind: 'int' },
      { key: 'costValue', kind: 'paise' },
      { key: 'retailValue', kind: 'paise' },
    ],
    rows,
  );
}

/**
 * Dead stock: units on hand at a location where nothing of that SKU has sold there for `days`
 * days, and the SKU has been stocked there for at least that long (new arrivals are not dead).
 */
export async function deadStock(
  ctx: AdminContext,
  opts: { days?: number; locationId?: string | null; now?: Date } = {},
): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const days = opts.days ?? 90;
  if (!Number.isInteger(days) || days < 1 || days > 730) throw invalid('days must be 1-730');
  const cutoff = new Date((opts.now ?? new Date()).getTime() - days * 86_400_000).toISOString();
  const rows = await run(
    ctx,
    sql`
    select sk.sku_code as "skuCode", sk.title, l.name as location, il.on_hand::int as "onHand",
           (il.on_hand::bigint * coalesce(c.avg_cost_paise, 0))::bigint as "costValue",
           to_char(m.last_sale at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as "lastSale",
           to_char(m.first_move at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as "stockedSince"
      from ${schema.inventoryLevels} il
      join ${schema.skus} sk on sk.id = il.sku_id
      join ${schema.locations} l on l.id = il.location_id
      left join ${schema.skuLocationCosts} c on c.sku_id = il.sku_id and c.location_id = il.location_id
      join lateral (
        select max(mv.created_at) filter (where mv.type = 'sale') as last_sale,
               min(mv.created_at) as first_move
          from ${schema.inventoryMovements} mv
         where mv.sku_id = il.sku_id and mv.location_id = il.location_id) m on true
     where il.on_hand > 0
       and m.first_move <= ${cutoff}::timestamptz
       and (m.last_sale is null or m.last_sale < ${cutoff}::timestamptz)
       and ${opts.locationId ? sql`il.location_id = ${opts.locationId}` : sql`true`}
     order by "costValue" desc, sk.sku_code, l.name`,
  );
  return build(
    [
      { key: 'skuCode', kind: 'text' },
      { key: 'title', kind: 'text' },
      { key: 'location', kind: 'text' },
      { key: 'onHand', kind: 'int' },
      { key: 'costValue', kind: 'paise' },
      { key: 'lastSale', kind: 'date' },
      { key: 'stockedSince', kind: 'date' },
    ],
    rows,
  );
}

// ---------------------------------------------------------------- fulfilment SLA

/**
 * Fulfilment SLA per location and mode for shipments of orders placed in the range:
 * hours from order to ready (first `ready_for_pickup` / `ready_to_ship`), hours to completion
 * (delivered or collected), share completed by the promised `eta_max_date`, expired and
 * cancelled counts. Hours are medians, so one stuck shipment does not hide the norm.
 */
export async function fulfilmentSla(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx,
    sql`
    with s as (
      select sh.*, o.placed_at,
             (select min(e.created_at) from ${schema.shipmentEvents} e
               where e.shipment_id = sh.id and e.to_status in ('ready_for_pickup', 'ready_to_ship')) as ready_at
        from ${schema.shipments} sh join ${schema.orders} o on o.id = sh.order_id
       where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz)
    select l.name as location, s.mode::text as mode, count(*)::int as shipments,
           count(s.ready_at)::int as ready,
           round((percentile_cont(0.5) within group (
             order by extract(epoch from s.ready_at - s.placed_at) / 3600))::numeric, 1) as "hoursToReady",
           count(s.delivered_at)::int as completed,
           round((percentile_cont(0.5) within group (
             order by extract(epoch from s.delivered_at - s.placed_at) / 3600))::numeric, 1) as "hoursToComplete",
           case when count(s.delivered_at) filter (where s.eta_max_date is not null) > 0 then
             round(100.0 * count(*) filter (
               where s.delivered_at is not null and s.eta_max_date is not null
                 and (s.delivered_at at time zone 'Asia/Kolkata')::date <= s.eta_max_date)
               / count(s.delivered_at) filter (where s.eta_max_date is not null), 1) end as "onTimePct",
           count(*) filter (where s.status = 'expired')::int as expired,
           count(*) filter (where s.status = 'cancelled')::int as cancelled,
           count(*) filter (where s.status in ('rto_initiated', 'rto_delivered'))::int as rto
      from s join ${schema.locations} l on l.id = s.location_id
     group by l.name, s.mode
     order by l.name, s.mode`,
  );
  return build(
    [
      { key: 'location', kind: 'text' },
      { key: 'mode', kind: 'text' },
      { key: 'shipments', kind: 'int' },
      { key: 'ready', kind: 'int' },
      { key: 'hoursToReady', kind: 'hours' },
      { key: 'completed', kind: 'int' },
      { key: 'hoursToComplete', kind: 'hours' },
      { key: 'onTimePct', kind: 'pct' },
      { key: 'expired', kind: 'int' },
      { key: 'cancelled', kind: 'int' },
      { key: 'rto', kind: 'int' },
    ],
    rows,
  );
}

// ---------------------------------------------------------------- CSV

/**
 * CSV for a report: `labels` maps column keys to headings; paise columns become rupees with two
 * decimals (same convention as catalogue CSV, D-032), so spreadsheets sum them directly.
 */
export function reportCsv(report: Report, labels: Record<string, string> = {}): string {
  const head = report.columns.map((c) => labels[c.key] ?? c.key);
  const body = report.rows.map((r) =>
    report.columns.map((c) => {
      const v = r[c.key];
      if (v === null || v === undefined) return '';
      if (c.kind === 'paise') return (Number(v) / 100).toFixed(2);
      return String(v);
    }),
  );
  // A leading = + - @ would make spreadsheets run the cell as a formula.
  const safe = (s: string) => (/^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s);
  return Papa.unparse({ fields: head.map(safe), data: body.map((row) => row.map(safe)) });
}
