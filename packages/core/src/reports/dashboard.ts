import { schema, sql } from '@gk/db';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { addDaysIst, istMidnight, istParts } from '../time';

export interface DashboardStats {
  today: { orders: number; revenuePaise: number };
  /** Last 7 IST days, oldest first, today included. */
  week: { date: string; orders: number; revenuePaise: number }[];
  openShipments: { status: string; count: number }[];
  lowStock: number;
  refundsNeedingAttention: number;
  pendingReturns: number;
  courierExceptions: number;
  failedNotifications: number;
}

/** Numbers for the admin dashboard (IST days; orders cancelled in full are left out). */
export async function dashboardStats(ctx: AdminContext, now = new Date()): Promise<DashboardStats> {
  assertCan(ctx.actor, 'reports.read');
  const today = istParts(now).date;
  const first = addDaysIst(today, -6);
  const start = istMidnight(first).toISOString();
  const end = istMidnight(addDaysIst(today, 1)).toISOString();
  const nowIso = now.toISOString();

  const days = (await ctx.db.execute(sql`
    select to_char(placed_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as date,
           count(*)::int as orders, coalesce(sum(total_paise), 0)::bigint as revenue
      from ${schema.orders}
     where placed_at >= ${start}::timestamptz and placed_at < ${end}::timestamptz
       and status <> 'cancelled'
     group by 1`)) as unknown as { date: string; orders: number; revenue: string }[];
  const byDate = new Map(days.map((d) => [d.date, d]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDaysIst(first, i);
    const d = byDate.get(date);
    return { date, orders: d?.orders ?? 0, revenuePaise: Number(d?.revenue ?? 0) };
  });

  const open = (await ctx.db.execute(sql`
    select status::text as status, count(*)::int as count from ${schema.shipments}
     where status not in ('delivered', 'cancelled', 'expired', 'rto_delivered')
     group by 1 order by 2 desc`)) as unknown as { status: string; count: number }[];

  const [c] = (await ctx.db.execute(sql`
    select
      (select count(*) from ${schema.inventoryLevels}
        where reorder_level > 0 and on_hand - reserved <= reorder_level)::int as low_stock,
      (select count(*) from ${schema.refunds}
        where status = 'failed'
           or (status in ('pending', 'processing') and created_at < ${nowIso}::timestamptz - interval '1 hour'))::int as refunds,
      (select count(*) from ${schema.returns} where status in ('requested', 'approved', 'picked_up'))::int as returns,
      (select count(*) from ${schema.shipments} where status in ('ndr', 'rto_initiated'))::int as courier,
      (select count(*) from ${schema.notifications}
        where status = 'failed' and updated_at > ${nowIso}::timestamptz - interval '7 days')::int as notifications
  `)) as unknown as {
    low_stock: number;
    refunds: number;
    returns: number;
    courier: number;
    notifications: number;
  }[];

  const t = week.at(-1)!;
  return {
    today: { orders: t.orders, revenuePaise: t.revenuePaise },
    week,
    openShipments: open,
    lowStock: c!.low_stock,
    refundsNeedingAttention: c!.refunds,
    pendingReturns: c!.returns,
    courierExceptions: c!.courier,
    failedNotifications: c!.notifications,
  };
}
