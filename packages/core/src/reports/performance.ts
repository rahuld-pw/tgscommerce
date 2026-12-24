import { schema, sql } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { assertAtLocation } from '../inventory/ledger';
import { buildReport, type DateRange, rangeBounds, type Report } from './index';

/**
 * Store and delivery agent performance (DECISIONS D-171). Shipments count when they were
 * created in the range (IST days); hours and minutes are medians, so one stuck order does not
 * hide the norm. Admins see every store; a store manager sees their own store only.
 */
function allow(ctx: AdminContext, locationId: string | null) {
  if (locationId) assertAtLocation(ctx.actor, locationId, 'manager');
  else assertCan(ctx.actor, 'reports.read');
}

const locFilter = (col: string, locationId: string | null) =>
  locationId ? sql`and ${sql.raw(col)} = ${locationId}` : sql``;

/**
 * Per store: shipments, median hours from confirmed to ready (packing speed), pickups ready and
 * collected, no-shows (expired), median queue wait at the desk, returns and exchanges done, and
 * till days closed with the cash short in total.
 */
export async function storePerformance(
  ctx: AdminContext,
  range: DateRange,
  opts: { locationId?: string | null } = {},
): Promise<Report> {
  const locationId = opts.locationId ?? null;
  allow(ctx, locationId);
  const { start, end } = rangeBounds(range);
  const rows = (await ctx.db.execute(sql`
    with s as (
      select sh.id, sh.location_id, sh.mode, sh.status, sh.created_at, sh.delivered_at,
             coalesce((select max(e.created_at) from ${schema.shipmentEvents} e
                        where e.shipment_id = sh.id and e.to_status = 'confirmed'), sh.created_at) as confirmed_at,
             (select min(e.created_at) from ${schema.shipmentEvents} e
               where e.shipment_id = sh.id and e.to_status in ('ready_for_pickup', 'ready_to_ship')) as ready_at
        from ${schema.shipments} sh
       where sh.created_at >= ${start}::timestamptz and sh.created_at < ${end}::timestamptz
         ${locFilter('sh.location_id', locationId)}),
    per as (
      select location_id,
             count(*)::int as shipments,
             round((percentile_cont(0.5) within group (
               order by extract(epoch from ready_at - confirmed_at) / 3600))::numeric, 1) as "hoursToPack",
             count(*) filter (where mode = 'pickup' and ready_at is not null)::int as "pickupsReady",
             count(*) filter (where mode = 'pickup' and delivered_at is not null)::int as collected,
             count(*) filter (where status = 'expired')::int as "noShows"
        from s group by location_id),
    q as (
      select location_id,
             round((percentile_cont(0.5) within group (
               order by extract(epoch from called_at - created_at) / 60))::numeric, 1) as "queueMinutes",
             count(*)::int as tokens
        from ${schema.queueTokens}
       where created_at >= ${start}::timestamptz and created_at < ${end}::timestamptz
         and called_at is not null ${locFilter('location_id', locationId)}
       group by location_id),
    r as (
      select sh.location_id, count(distinct rt.id)::int as returns
        from ${schema.returns} rt join ${schema.shipments} sh on sh.id = rt.shipment_id
       where rt.created_at >= ${start}::timestamptz and rt.created_at < ${end}::timestamptz
         ${locFilter('sh.location_id', locationId)}
       group by sh.location_id),
    x as (
      select location_id, count(*)::int as exchanges
        from ${schema.sizeExchanges}
       where status = 'completed'
         and completed_at >= ${start}::timestamptz and completed_at < ${end}::timestamptz
         ${locFilter('location_id', locationId)}
       group by location_id),
    tl as (
      select location_id, count(*)::int as "tillDays",
             count(*) filter (where status <> 'balanced')::int as "tillOff",
             coalesce(sum(least(cash_diff_paise, 0)) + sum(least(upi_diff_paise, 0)), 0)::int as "tillShort"
        from ${schema.tillCloses}
       where business_date between ${range.from}::date and ${range.to}::date
         ${locFilter('location_id', locationId)}
       group by location_id),
    hp as (
      select location_id, count(*)::int as "helpRequests",
             round((percentile_cont(0.5) within group (
               order by extract(epoch from first_reply_at - created_at) / 3600))::numeric, 1) as "helpReplyHours"
        from ${schema.helpRequests}
       where created_at >= ${start}::timestamptz and created_at < ${end}::timestamptz
         ${locFilter('location_id', locationId)}
       group by location_id)
    select l.name as location, coalesce(per.shipments, 0) as shipments, per."hoursToPack",
           coalesce(per."pickupsReady", 0) as "pickupsReady", coalesce(per.collected, 0) as collected,
           coalesce(per."noShows", 0) as "noShows",
           case when per."pickupsReady" > 0
                then round(100.0 * per."noShows" / per."pickupsReady", 1) end as "noShowPct",
           q."queueMinutes", coalesce(q.tokens, 0) as tokens,
           coalesce(r.returns, 0) as returns, coalesce(x.exchanges, 0) as exchanges,
           coalesce(tl."tillDays", 0) as "tillDays", coalesce(tl."tillOff", 0) as "tillOff",
           coalesce(tl."tillShort", 0) as "tillShort",
           coalesce(hp."helpRequests", 0) as "helpRequests", hp."helpReplyHours"
      from ${schema.locations} l
      left join per on per.location_id = l.id
      left join q on q.location_id = l.id
      left join r on r.location_id = l.id
      left join x on x.location_id = l.id
      left join tl on tl.location_id = l.id
      left join hp on hp.location_id = l.id
     where l.active ${locFilter('l.id', locationId)}
       and (per.shipments is not null or q.tokens is not null or tl."tillDays" is not null
            or ${locationId ? sql`true` : sql`false`})
     order by l.name`)) as unknown as Record<string, unknown>[];
  return buildReport(
    [
      { key: 'location', kind: 'text' },
      { key: 'shipments', kind: 'int' },
      { key: 'hoursToPack', kind: 'hours' },
      { key: 'pickupsReady', kind: 'int' },
      { key: 'collected', kind: 'int' },
      { key: 'noShows', kind: 'int' },
      { key: 'noShowPct', kind: 'pct' },
      { key: 'tokens', kind: 'int' },
      { key: 'queueMinutes', kind: 'minutes' },
      { key: 'returns', kind: 'int' },
      { key: 'exchanges', kind: 'int' },
      { key: 'tillDays', kind: 'int' },
      { key: 'tillOff', kind: 'int' },
      { key: 'tillShort', kind: 'paise' },
      { key: 'helpRequests', kind: 'int' },
      { key: 'helpReplyHours', kind: 'hours' },
    ],
    rows,
  );
}

/**
 * Per delivery agent (own delivery): drops given, delivered, delivered on the first attempt,
 * failed attempts, refused at the door, median hours out for delivery → delivered, and
 * cash on delivery collected.
 */
export async function agentPerformance(
  ctx: AdminContext,
  range: DateRange,
  opts: { locationId?: string | null } = {},
): Promise<Report> {
  const locationId = opts.locationId ?? null;
  allow(ctx, locationId);
  const { start, end } = rangeBounds(range);
  const rows = (await ctx.db.execute(sql`
    with s as (
      select sh.id, sh.agent_id, sh.location_id, sh.status, sh.delivered_at, sh.delivery_attempts,
             (select min(e.created_at) from ${schema.shipmentEvents} e
               where e.shipment_id = sh.id and e.to_status = 'out_for_delivery') as out_at,
             (select count(*) from ${schema.shipmentEvents} e
               where e.shipment_id = sh.id and e.to_status = 'rejected_at_door') as refused
        from ${schema.shipments} sh
       where sh.mode = 'own_delivery' and sh.agent_id is not null
         and sh.created_at >= ${start}::timestamptz and sh.created_at < ${end}::timestamptz
         ${locFilter('sh.location_id', locationId)}),
    -- Cash on delivery the agent collected: kept items of delivered COD drops (as the till).
    cod as (
      select si.shipment_id, sum(oi.line_total_paise + oi.shipping_alloc_paise) as paise
        from s
        join ${schema.orders} o on o.id = (select order_id from ${schema.shipments} where id = s.id)
        join ${schema.shipmentItems} si on si.shipment_id = s.id
        join ${schema.orderItems} oi on oi.id = si.order_item_id
       where s.delivered_at is not null and o.payment_mode = 'cod'
         and si.open_box_result is distinct from 'rejected'
       group by si.shipment_id)
    select coalesce(nullif(trim(p.full_name), ''), p.email, p.phone, '—') as agent,
           l.name as location,
           count(*)::int as drops,
           count(s.delivered_at)::int as delivered,
           count(*) filter (where s.delivered_at is not null and s.delivery_attempts = 0)::int as "firstAttempt",
           case when count(s.delivered_at) > 0 then round(100.0 * count(*) filter (
             where s.delivered_at is not null and s.delivery_attempts = 0) / count(s.delivered_at), 1) end
             as "firstAttemptPct",
           coalesce(sum(s.delivery_attempts), 0)::int as "failedAttempts",
           coalesce(sum(s.refused), 0)::int as refused,
           count(*) filter (where s.status in ('out_for_delivery', 'rescheduled', 'delivery_failed'))::int as "openNow",
           round((percentile_cont(0.5) within group (
             order by extract(epoch from s.delivered_at - s.out_at) / 3600))::numeric, 1) as "hoursToDeliver",
           coalesce(sum(cod.paise), 0)::int as "codCollected"
      from s
      left join cod on cod.shipment_id = s.id
      join ${schema.profiles} p on p.id = s.agent_id
      join ${schema.locations} l on l.id = s.location_id
     group by p.id, p.full_name, p.email, p.phone, l.name
     order by l.name, agent`)) as unknown as Record<string, unknown>[];
  return buildReport(
    [
      { key: 'agent', kind: 'text' },
      { key: 'location', kind: 'text' },
      { key: 'drops', kind: 'int' },
      { key: 'delivered', kind: 'int' },
      { key: 'firstAttempt', kind: 'int' },
      { key: 'firstAttemptPct', kind: 'pct' },
      { key: 'failedAttempts', kind: 'int' },
      { key: 'refused', kind: 'int' },
      { key: 'openNow', kind: 'int' },
      { key: 'hoursToDeliver', kind: 'hours' },
      { key: 'codCollected', kind: 'paise' },
    ],
    rows,
  );
}
