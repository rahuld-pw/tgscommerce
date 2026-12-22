import { type Executor, schema, sql } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid } from '../errors';
import { type DateRange, type Report, rangeBounds } from '../reports';
import { textArray } from '../sql';
import { addDaysIst, istMidnight, istParts } from '../time';

/**
 * Growth reports (D-136): demand forecast, list completion, pickup no-shows, stock-outs and
 * own-brand margin, plus the school partner dashboard (D-132). Same Report shape as the
 * Phase 9 reports, so the admin page and CSV export handle them.
 */

function build(columns: Report['columns'], raw: Record<string, unknown>[]): Report {
  const rows = raw.map((r) => {
    const o: Report['rows'][number] = {};
    for (const c of columns) {
      const v = r[c.key];
      o[c.key] =
        v === null || v === undefined
          ? null
          : c.kind === 'text' || c.kind === 'date'
            ? String(v)
            : Number(v);
    }
    return o;
  });
  const totals: Record<string, number> = {};
  for (const c of columns)
    if (c.kind === 'int' || c.kind === 'paise')
      totals[c.key] = rows.reduce((s, r) => s + (Number(r[c.key]) || 0), 0);
  return { columns, rows, totals };
}

const run = async (db: Executor, q: ReturnType<typeof sql>) =>
  (await db.execute(q)) as unknown as Record<string, unknown>[];

/**
 * What to buy for the season: units sold in the same window last year (by SKU), grown by
 * `growthPct`, plus open pre-orders, against what is available now. `from` is the first day
 * of the window (IST), `days` its length.
 */
export async function demandForecast(
  ctx: AdminContext,
  opts: { from?: string; days?: number; growthPct?: number; locationId?: string | null } = {},
): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const from = opts.from ?? istParts(new Date()).date;
  const days = opts.days ?? 60;
  const growth = opts.growthPct ?? 10;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw invalid('bad date');
  if (!Number.isInteger(days) || days < 7 || days > 180) throw invalid('days must be 7 to 180');
  if (!Number.isFinite(growth) || growth < -90 || growth > 500) throw invalid('growth -90 to 500%');
  const lyFrom = `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`;
  const start = istMidnight(lyFrom).toISOString();
  const end = istMidnight(addDaysIst(lyFrom, days)).toISOString();
  const loc = opts.locationId ?? null;
  const rows = await run(
    ctx.db,
    sql`
    with sold as (
      select oi.sku_id, sum(si.qty)::int as units
        from ${schema.orderItems} oi
        join ${schema.orders} o on o.id = oi.order_id
        join lateral (select s.location_id, sum(x.quantity) filter (where x.component_sku_id is null) as qty
                        from ${schema.shipmentItems} x join ${schema.shipments} s on s.id = x.shipment_id
                       where x.order_item_id = oi.id group by s.location_id) si on true
       where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
         and o.status not in ('cancelled')
         and (${loc}::uuid is null or si.location_id = ${loc}::uuid)
       group by oi.sku_id),
    pre as (
      select i.sku_id, sum(i.quantity)::int as units from ${schema.preorderItems} i
        join ${schema.preorders} p on p.id = i.preorder_id
       where p.status in ('open', 'notified') group by i.sku_id),
    stock as (
      select sku_id, sum(greatest(on_hand - reserved, 0))::int as units from ${schema.inventoryLevels}
       where (${loc}::uuid is null or location_id = ${loc}::uuid) group by sku_id)
    select sk.sku_code as "skuCode", pr.name || ' ' || sk.title as title,
           coalesce(sold.units, 0) as "lastYear", coalesce(pre.units, 0) as preorders,
           (ceil(coalesce(sold.units, 0) * (1 + ${growth}::numeric / 100)) + coalesce(pre.units, 0))::int as forecast,
           coalesce(stock.units, 0) as available,
           greatest(0, ceil(coalesce(sold.units, 0) * (1 + ${growth}::numeric / 100)) + coalesce(pre.units, 0)
                        - coalesce(stock.units, 0))::int as "suggestedBuy"
      from ${schema.skus} sk
      join ${schema.products} pr on pr.id = sk.product_id
      left join sold on sold.sku_id = sk.id
      left join pre on pre.sku_id = sk.id
      left join stock on stock.sku_id = sk.id
     where sk.active and (sold.units > 0 or pre.units > 0)
     order by "suggestedBuy" desc, "lastYear" desc, sk.sku_code
     limit 1000`,
  );
  return build(
    [
      { key: 'skuCode', kind: 'text' },
      { key: 'title', kind: 'text' },
      { key: 'lastYear', kind: 'int' },
      { key: 'preorders', kind: 'int' },
      { key: 'forecast', kind: 'int' },
      { key: 'available', kind: 'int' },
      { key: 'suggestedBuy', kind: 'int' },
    ],
    rows,
  );
}

/** SQL fragment: per booklist and family, the share of the list's required items bought. */
function completionCte(start: string, end: string, schoolId: string | null) {
  return sql`
    req as (
      select b.id as booklist_id, b.school_id, b.grade, b.academic_year, i.sku_id
        from ${schema.booklists} b join ${schema.booklistItems} i on i.booklist_id = b.id
       where b.status <> 'draft' and not i.optional
         and (${schoolId}::uuid is null or b.school_id = ${schoolId}::uuid)),
    bought as (
      select distinct o.user_id, oi.sku_id from ${schema.orders} o
        join ${schema.orderItems} oi on oi.order_id = o.id
       where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
         and o.status not in ('cancelled')),
    fam as (
      select r.booklist_id, b.user_id,
             count(distinct b.sku_id)::numeric / nullif((select count(*) from req r2 where r2.booklist_id = r.booklist_id), 0) as share
        from req r join bought b on b.sku_id = r.sku_id
       group by r.booklist_id, b.user_id)`;
}

/** List completion: of families who bought from a school list, how much of it and how many in full. */
export async function listCompletion(
  ctx: AdminContext,
  range: DateRange,
  schoolId: string | null = null,
): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  return listCompletionFor(ctx.db, range, schoolId);
}

export async function listCompletionFor(
  db: Executor,
  range: DateRange,
  schoolId: string | null,
): Promise<Report> {
  const { start, end } = rangeBounds(range);
  const rows = await run(
    db,
    sql`
    with ${completionCte(start, end, schoolId)}
    select s.name as school, b.grade::int as grade, b.academic_year as year, b.title,
           count(f.user_id)::int as families,
           count(f.user_id) filter (where f.share >= 1)::int as complete,
           round(100 * avg(f.share), 1) as "completionPct",
           (select count(*) from ${schema.preorders} p where p.booklist_id = b.id
              and p.status in ('open', 'notified'))::int as preorders
      from ${schema.booklists} b
      join ${schema.schools} s on s.id = b.school_id
      left join fam f on f.booklist_id = b.id
     where b.status <> 'draft' and (${schoolId}::uuid is null or b.school_id = ${schoolId}::uuid)
     group by b.id, s.name, b.grade, b.academic_year, b.title
     order by s.name, b.grade`,
  );
  return build(
    [
      { key: 'school', kind: 'text' },
      { key: 'grade', kind: 'int' },
      { key: 'year', kind: 'text' },
      { key: 'title', kind: 'text' },
      { key: 'families', kind: 'int' },
      { key: 'complete', kind: 'int' },
      { key: 'completionPct', kind: 'pct' },
      { key: 'preorders', kind: 'int' },
    ],
    rows,
  );
}

/** Pickup no-shows per store: pickups that became ready in the range, collected vs expired. */
export async function pickupNoShows(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx.db,
    sql`
    with ready as (
      select s.id, s.location_id, s.status, s.pickup_slot_at from ${schema.shipments} s
       where s.mode = 'pickup' and exists (
         select 1 from ${schema.shipmentEvents} e where e.shipment_id = s.id
            and e.to_status = 'ready_for_pickup'
            and e.created_at >= ${start}::timestamptz and e.created_at < ${end}::timestamptz))
    select l.name as location, count(*)::int as ready,
           count(*) filter (where r.status = 'delivered')::int as collected,
           count(*) filter (where r.status = 'expired')::int as expired,
           count(*) filter (where r.status = 'ready_for_pickup')::int as waiting,
           count(*) filter (where r.pickup_slot_at is not null)::int as "withSlot",
           case when count(*) filter (where r.status in ('delivered', 'expired')) > 0 then
             round(100.0 * count(*) filter (where r.status = 'expired')
               / count(*) filter (where r.status in ('delivered', 'expired')), 1) end as "noShowPct"
      from ready r join ${schema.locations} l on l.id = r.location_id
     group by l.name order by l.name`,
  );
  return build(
    [
      { key: 'location', kind: 'text' },
      { key: 'ready', kind: 'int' },
      { key: 'collected', kind: 'int' },
      { key: 'expired', kind: 'int' },
      { key: 'waiting', kind: 'int' },
      { key: 'withSlot', kind: 'int' },
      { key: 'noShowPct', kind: 'pct' },
    ],
    rows,
  );
}

/** Stock-outs: items that sold at a store in the range and have nothing left to sell there now. */
export async function stockOuts(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx.db,
    sql`
    select l.name as location, sk.sku_code as "skuCode", pr.name || ' ' || sk.title as title,
           (-sum(m.qty_on_hand_delta))::int as sold,
           to_char(max(m.created_at) at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as "lastSale",
           greatest(coalesce(il.on_hand - il.reserved, 0), 0)::int as available
      from ${schema.inventoryMovements} m
      join ${schema.skus} sk on sk.id = m.sku_id
      join ${schema.products} pr on pr.id = sk.product_id
      join ${schema.locations} l on l.id = m.location_id
      left join ${schema.inventoryLevels} il on il.sku_id = m.sku_id and il.location_id = m.location_id
     where m.type = 'sale' and m.created_at >= ${start}::timestamptz and m.created_at < ${end}::timestamptz
     group by l.name, sk.sku_code, pr.name, sk.title, il.on_hand, il.reserved
    having coalesce(il.on_hand - il.reserved, 0) <= 0
     order by sold desc, l.name, sk.sku_code
     limit 500`,
  );
  return build(
    [
      { key: 'location', kind: 'text' },
      { key: 'skuCode', kind: 'text' },
      { key: 'title', kind: 'text' },
      { key: 'sold', kind: 'int' },
      { key: 'lastSale', kind: 'date' },
      { key: 'available', kind: 'int' },
    ],
    rows,
  );
}

/** Own brand vs other brands: sales, cost of goods (average cost) and margin. */
export async function ownBrandMargin(ctx: AdminContext, range: DateRange): Promise<Report> {
  assertCan(ctx.actor, 'reports.read');
  const { start, end } = rangeBounds(range);
  const rows = await run(
    ctx.db,
    sql`
    with lines as (
      select p.private_label, oi.quantity, oi.line_total_paise, oi.taxable_paise,
             coalesce((select avg(c.avg_cost_paise) from ${schema.skuLocationCosts} c where c.sku_id = oi.sku_id), 0) as cost
        from ${schema.orderItems} oi
        join ${schema.orders} o on o.id = oi.order_id
        join ${schema.skus} s on s.id = oi.sku_id
        join ${schema.products} p on p.id = s.product_id
       where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
         and o.status <> 'cancelled' and not oi.is_kit)
    select case when private_label then 'Own brand' else 'Other brands' end as "group",
           sum(quantity)::int as units,
           sum(line_total_paise)::bigint as "netSales",
           sum(taxable_paise)::bigint as "salesExGst",
           round(sum(cost * quantity))::bigint as "costOfGoods",
           (sum(taxable_paise) - round(sum(cost * quantity)))::bigint as margin,
           case when sum(taxable_paise) > 0 then
             round(100.0 * (sum(taxable_paise) - sum(cost * quantity)) / sum(taxable_paise), 1) end as "marginPct"
      from lines group by private_label order by private_label desc`,
  );
  return build(
    [
      { key: 'group', kind: 'text' },
      { key: 'units', kind: 'int' },
      { key: 'netSales', kind: 'paise' },
      { key: 'salesExGst', kind: 'paise' },
      { key: 'costOfGoods', kind: 'paise' },
      { key: 'margin', kind: 'paise' },
      { key: 'marginPct', kind: 'pct' },
    ],
    rows,
  );
}

// ---------------------------------------------------------------- school partner dashboard

export interface PartnerDashboard {
  school: { id: string; name: string; city: string; partnerShareBp: number };
  range: DateRange;
  families: number;
  orders: number;
  units: number;
  netSalesPaise: number;
  partnerSharePaise: number;
  openPreorders: number;
  completion: Report;
  byClass: { grade: number; families: number; units: number; netSalesPaise: number }[];
}

/**
 * What a school sees (D-132): aggregates only, never a parent's name or contact. Sales are
 * order lines of products and kits marked for the school. The caller checks the viewer is an
 * admin or a partner of this school.
 */
export async function partnerDashboard(
  db: Executor,
  schoolId: string,
  range: DateRange,
): Promise<PartnerDashboard | null> {
  const { start, end } = rangeBounds(range);
  const [school] = await db
    .select({
      id: schema.schools.id,
      name: schema.schools.name,
      city: schema.schools.city,
      partnerShareBp: schema.schools.partnerShareBp,
    })
    .from(schema.schools)
    .where(sql`${schema.schools.id} = ${schoolId}`);
  if (!school) return null;
  const lines = sql`
    select o.user_id, o.id as order_id, oi.quantity, oi.line_total_paise,
           coalesce(k.grade, (select min(pg.grade) from ${schema.productGrades} pg where pg.product_id = p.id)) as grade
      from ${schema.orderItems} oi
      join ${schema.orders} o on o.id = oi.order_id
      join ${schema.skus} s on s.id = oi.sku_id
      join ${schema.products} p on p.id = s.product_id
      left join ${schema.kits} k on k.sku_id = oi.sku_id
     where o.placed_at >= ${start}::timestamptz and o.placed_at < ${end}::timestamptz
       and o.status <> 'cancelled'
       and (k.school_id = ${schoolId} or exists (select 1 from ${schema.productSchools} ps
              where ps.product_id = p.id and ps.school_id = ${schoolId}))`;
  const [t] = (await db.execute(sql`
    select count(distinct user_id)::int as families, count(distinct order_id)::int as orders,
           coalesce(sum(quantity), 0)::int as units, coalesce(sum(line_total_paise), 0)::bigint as net
      from (${lines}) x`)) as unknown as {
    families: number;
    orders: number;
    units: number;
    net: number;
  }[];
  const byClass = (await db.execute(sql`
    select grade, count(distinct user_id)::int as families, sum(quantity)::int as units,
           sum(line_total_paise)::bigint as net
      from (${lines}) x where grade is not null group by grade order by grade`)) as unknown as {
    grade: number;
    families: number;
    units: number;
    net: number;
  }[];
  const [pre] = (await db.execute(sql`
    select count(*)::int as n from ${schema.preorders} p join ${schema.booklists} b on b.id = p.booklist_id
     where b.school_id = ${schoolId} and p.status in ('open', 'notified')`)) as unknown as {
    n: number;
  }[];
  const net = Number(t?.net ?? 0);
  return {
    school,
    range,
    families: t?.families ?? 0,
    orders: t?.orders ?? 0,
    units: t?.units ?? 0,
    netSalesPaise: net,
    partnerSharePaise: Math.floor((net * school.partnerShareBp) / 10_000),
    openPreorders: pre?.n ?? 0,
    completion: await listCompletionFor(db, range, schoolId),
    byClass: byClass.map((r) => ({
      grade: Number(r.grade),
      families: r.families,
      units: r.units,
      netSalesPaise: Number(r.net),
    })),
  };
}

// ---------------------------------------------------------------- checkout add-ons

/** Product ids offered as add-ons on the cart and checkout (not already in the cart, by slug). */
export async function checkoutAddonIds(
  db: Executor,
  excludeSlugs: readonly string[] = [],
  limit = 6,
): Promise<string[]> {
  const rows = (await db.execute(sql`
    select p.id from ${schema.products} p
     where p.checkout_addon and p.status = 'active'
       and not (p.slug = any(${textArray(excludeSlugs.length ? excludeSlugs : [''])}))
       and exists (select 1 from ${schema.skus} s where s.product_id = p.id and s.active)
     order by p.private_label desc, p.name
     limit ${limit}`)) as unknown as { id: string }[];
  return rows.map((r) => r.id);
}

/** Names of the given schools (partner dashboard school picker). */
export async function schoolNames(
  db: Executor,
  ids: readonly string[],
): Promise<{ id: string; name: string }[]> {
  if (!ids.length) return [];
  return (await db.execute(sql`
    select id::text, name from ${schema.schools}
     where id::text = any(${textArray(ids)}) order by name`)) as unknown as {
    id: string;
    name: string;
  }[];
}
