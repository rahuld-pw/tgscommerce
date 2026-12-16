import Link from 'next/link';
import type { Route } from 'next';
import { dashboardStats } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const DAY = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));

export default async function AdminDashboard() {
  const { ctx } = await pageAdmin();
  const s = await dashboardStats(ctx);
  const tiles: [string, string | number, Route | null][] = [
    [t.dashboard.todayOrders, s.today.orders, '/admin/orders'],
    [t.dashboard.todayRevenue, formatInr(s.today.revenuePaise), '/admin/reports?kind=sales'],
    [t.dashboard.lowStock, s.lowStock, '/admin/inventory'],
    [t.dashboard.refunds, s.refundsNeedingAttention, '/admin/refunds'],
    [t.dashboard.returns, s.pendingReturns, '/admin/returns'],
    [t.dashboard.courier, s.courierExceptions, '/admin/couriers'],
    [t.dashboard.failedNotifications, s.failedNotifications, '/admin/notifications?status=failed'],
  ];
  const max = Math.max(1, ...s.week.map((d) => d.revenuePaise));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.admin.dashboard}</h1>
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-4" data-testid="dashboard-tiles">
        {tiles.map(([label, value, href]) => (
          <li key={label}>
            <Card className="h-full p-4">
              <p className="text-sm text-ink-500">{label}</p>
              <p className="text-2xl font-semibold tabular-nums">
                {href ? <Link href={href}>{value}</Link> : value}
              </p>
            </Card>
          </li>
        ))}
      </ul>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle>{t.dashboard.week}</CardTitle>
          <div className="mt-4 flex h-40 items-end gap-3" aria-hidden="true">
            {s.week.map((d) => (
              <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
                <div
                  className="mx-auto w-3/5 max-w-8 rounded-t bg-brand-600 group-hover:bg-brand-700"
                  style={{
                    height: `${Math.max(d.revenuePaise ? 2 : 0, (d.revenuePaise / max) * 100)}%`,
                  }}
                />
                <span className="pointer-events-none absolute -top-8 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink-900 px-2 py-1 text-xs text-white group-hover:block">
                  {formatInr(d.revenuePaise)} · {format(t.dashboard.ordersCount, { n: d.orders })}
                </span>
              </div>
            ))}
          </div>
          <div
            className="mt-1 flex gap-3 border-t border-ink-200 pt-1 text-xs text-ink-500"
            aria-hidden="true"
          >
            {s.week.map((d) => (
              <span key={d.date} className="flex-1 text-center">
                {dayLabel(d.date)}
              </span>
            ))}
          </div>
          <table className="sr-only">
            <caption>{t.dashboard.week}</caption>
            <tbody>
              {s.week.map((d) => (
                <tr key={d.date}>
                  <th scope="row">{d.date}</th>
                  <td>{formatInr(d.revenuePaise)}</td>
                  <td>{format(t.dashboard.ordersCount, { n: d.orders })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card>
          <CardTitle>{t.dashboard.openShipments}</CardTitle>
          {!s.openShipments.length && (
            <p className="mt-2 text-sm text-ink-500">{t.dashboard.nothingOpen}</p>
          )}
          <ul className="mt-2 space-y-1 text-sm">
            {s.openShipments.map((o) => (
              <li key={o.status} className="flex justify-between">
                <Link href="/admin/orders" className="text-brand-700 underline">
                  {(t.orders.shipmentStatus as Record<string, string>)[o.status] ?? o.status}
                </Link>
                <span className="tabular-nums">{o.count}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
