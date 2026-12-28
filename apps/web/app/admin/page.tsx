import Link from 'next/link';
import type { Route } from 'next';
import type { SVGProps } from 'react';
import {
  dashboardStats,
  deliveryFeesMissing,
  latePurchaseOrders,
  listPaymentChecks,
  openBulkRequests,
  overdueBulkCount,
  pendingApprovalCount,
  pendingReviewCount,
  searchGaps,
  unreviewedTillShortfalls,
} from '@gk/core';
import {
  AlertIcon,
  ArrowRightIcon,
  BellIcon,
  BoxIcon,
  ChartIcon,
  KitIcon,
  PlusIcon,
  RefundIcon,
  ReturnIcon,
  SparkIcon,
  TicketIcon,
  TruckIcon,
  WarehouseIcon,
} from '@/components/icons';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { currentUser } from '@/server/auth';
import { uploadsWillVanish } from '@/server/services';

const DAY = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const LONG_DAY = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'Asia/Kolkata',
});
const HOUR = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  hourCycle: 'h23',
  timeZone: 'Asia/Kolkata',
});
const dayLabel = (d: string) => DAY.format(new Date(`${d}T00:00:00Z`));

type Icon = (p: SVGProps<SVGSVGElement>) => React.ReactNode;
type Tone = 'brand' | 'accent' | 'warning' | 'danger' | 'info';
const TONES: Record<Tone, string> = {
  brand: 'from-brand-400 to-brand-600',
  accent: 'from-accent-500 to-accent-700',
  warning: 'from-amber-400 to-amber-600',
  danger: 'from-rose-500 to-rose-700',
  info: 'from-sky-500 to-sky-700',
};

export default async function AdminDashboard() {
  const [{ ctx }, user] = await Promise.all([pageAdmin(), currentUser()]);
  const [s, [lastCheck], tillShort, gaps, latePos, bulkOpen, bulkOverdue, reviews, approvals] =
    await Promise.all([
      dashboardStats(ctx),
      listPaymentChecks(ctx, { limit: 1 }),
      unreviewedTillShortfalls(ctx),
      searchGaps(ctx),
      latePurchaseOrders(ctx),
      openBulkRequests(ctx),
      overdueBulkCount(ctx),
      pendingReviewCount(ctx),
      pendingApprovalCount(ctx.db),
    ]);
  const feesMissing = await deliveryFeesMissing(ctx.db);
  const notices: [string, Route, string, string][] = [
    [
      format(t.approvals.alert, { n: approvals }),
      '/admin/approvals' as Route,
      'approvals-alert',
      'bg-amber-50 text-warning ring-amber-600/20 hover:bg-amber-100',
    ],
    [
      format(t.bulk.alertOverdue, { n: bulkOverdue }),
      '/admin/bulk?tab=due' as Route,
      'bulk-overdue-alert',
      'bg-red-50 text-danger ring-red-600/20 hover:bg-red-100',
    ],
    [
      format(t.bulk.alertOpen, { n: bulkOpen }),
      '/admin/bulk' as Route,
      'bulk-open-alert',
      'bg-sky-50 text-sky-900 ring-sky-600/20 hover:bg-sky-100',
    ],
    [
      format(t.purchaseOrders.alert, { n: latePos }),
      '/admin/purchase-orders' as Route,
      'late-po-alert',
      'bg-amber-50 text-warning ring-amber-600/20 hover:bg-amber-100',
    ],
    [
      format(t.reviews.alert, { n: reviews }),
      '/admin/reviews' as Route,
      'reviews-alert',
      'bg-sky-50 text-sky-900 ring-sky-600/20 hover:bg-sky-100',
    ],
  ];
  const counts = [approvals, bulkOverdue, bulkOpen, latePos, reviews];
  const now = new Date();
  const hour = Number(HOUR.format(now));
  const name = user?.fullName?.trim().split(/\s+/)[0] || t.nav.admin;
  const greeting = format(
    hour < 12 ? t.dashboard.morning : hour < 17 ? t.dashboard.afternoon : t.dashboard.evening,
    { name },
  );

  const attention: [string, number, Route, Icon, Tone][] = [
    [t.dashboard.lowStock, s.lowStock, '/admin/inventory', WarehouseIcon, 'warning'],
    [t.dashboard.refunds, s.refundsNeedingAttention, '/admin/refunds', RefundIcon, 'danger'],
    [t.dashboard.returns, s.pendingReturns, '/admin/returns', ReturnIcon, 'info'],
    [t.dashboard.courier, s.courierExceptions, '/admin/couriers', TruckIcon, 'accent'],
    [
      t.dashboard.failedNotifications,
      s.failedNotifications,
      '/admin/notifications?status=failed' as Route,
      BellIcon,
      'danger',
    ],
  ];
  const quick: [string, Route, Icon][] = [
    [t.dashboard.addProduct, '/admin/products/new', PlusIcon],
    [t.dashboard.addKit, '/admin/kits/new', KitIcon],
    [t.dashboard.newOffer, '/admin/offers/new', SparkIcon],
    [t.dashboard.newCoupon, '/admin/coupons/new', TicketIcon],
    [t.dashboard.viewOrders, '/admin/orders', BoxIcon],
    [t.dashboard.viewReports, '/admin/reports', ChartIcon],
  ];

  const max = Math.max(1, ...s.week.map((d) => d.revenuePaise));
  const weekTotal = s.week.reduce((a, d) => a + d.revenuePaise, 0);
  const best = s.week.reduce((a, d) => (d.revenuePaise > a.revenuePaise ? d : a), s.week[0]!);
  const openTotal = Math.max(
    1,
    s.openShipments.reduce((a, o) => a + o.count, 0),
  );
  const needs = attention.filter(([, n]) => n > 0).length;

  return (
    <div className="space-y-6">
      {lastCheck && (lastCheck.status === 'issues' || lastCheck.status === 'failed') ? (
        <Link
          href={`/admin/payment-check?id=${lastCheck.id}` as Route}
          data-testid="payment-check-alert"
          className="block rounded-2xl bg-amber-50 p-4 text-sm text-warning ring-1 ring-amber-600/20 hover:bg-amber-100"
        >
          {(lastCheck.status === 'failed' ? t.paymentCheck.alertFailed : t.paymentCheck.alert)
            .replace('{day}', lastCheck.checkDate)
            .replace('{n}', String(lastCheck.issueCount))}
        </Link>
      ) : null}
      {tillShort > 0 ? (
        <Link
          href={'/admin/tills' as Route}
          data-testid="till-alert"
          className="block rounded-2xl bg-red-50 p-4 text-sm text-danger ring-1 ring-red-600/20 hover:bg-red-100"
        >
          {t.till.admin.alert.replace('{n}', String(tillShort))}
        </Link>
      ) : null}
      {gaps.count > 0 ? (
        <Link
          href={'/admin/search' as Route}
          data-testid="search-gaps-alert"
          className="block rounded-2xl bg-sky-50 p-4 text-sm text-sky-900 ring-1 ring-sky-600/20 hover:bg-sky-100"
        >
          {format(t.searchWords.alert, {
            n: gaps.count,
            examples: gaps.examples.map((q) => `“${q}”`).join(', '),
          })}
        </Link>
      ) : null}
      {feesMissing ? (
        <Link
          href={'/admin/shipping-fees' as Route}
          data-testid="fees-missing"
          className="block rounded-2xl bg-red-50 p-4 text-sm text-danger ring-1 ring-red-600/20 hover:bg-red-100"
        >
          {t.admin.deliveryFeesMissing}
        </Link>
      ) : null}
      {uploadsWillVanish() ? (
        <p
          data-testid="storage-warning"
          className="rounded-2xl bg-red-50 p-4 text-sm text-danger ring-1 ring-red-600/20"
        >
          {t.admin.uploadsVanish}
        </p>
      ) : null}
      {notices.map(([text, href, id, cls], i) =>
        counts[i]! > 0 ? (
          <Link
            key={id}
            href={href}
            data-testid={id}
            className={`block rounded-2xl p-4 text-sm ring-1 ${cls}`}
          >
            {text}
          </Link>
        ) : null,
      )}
      {/* Hero: greeting and today's numbers. */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 p-6 text-white shadow-lift sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 size-72 rounded-full bg-brand-500/30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-1/3 size-64 rounded-full bg-accent-500/30 blur-3xl"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="space-y-1">
            <p className="text-xs font-bold tracking-[0.14em] text-white/60 uppercase">
              {LONG_DAY.format(now)}
            </p>
            <h1 className="sr-only">{t.admin.dashboard}</h1>
            <p className="font-display text-[clamp(1.5rem,1.2rem+1vw,1.9rem)] leading-tight font-extrabold tracking-tight text-white">
              {greeting}
            </p>
            <p className="text-sm text-white/70">{t.dashboard.intro}</p>
          </div>
          <ul className="grid grid-cols-2 gap-3" data-testid="dashboard-tiles">
            <li>
              <Link
                href="/admin/orders"
                className="block min-w-36 rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/15"
              >
                <p className="text-xs text-white/70">{t.dashboard.todayOrders}</p>
                <p className="font-display text-3xl font-extrabold tabular-nums">
                  {s.today.orders}
                </p>
              </Link>
            </li>
            <li>
              <Link
                href={'/admin/reports?kind=sales' as Route}
                className="block min-w-36 rounded-2xl bg-white/10 p-4 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/15"
              >
                <p className="text-xs text-white/70">{t.dashboard.todayRevenue}</p>
                <p className="font-display text-3xl font-extrabold tabular-nums">
                  {formatInr(s.today.revenuePaise)}
                </p>
              </Link>
            </li>
          </ul>
        </div>
      </section>

      {/* Things to look at, coloured by kind. */}
      <section aria-labelledby="attention-title" className="space-y-3">
        <div className="flex items-center gap-2">
          <AlertIcon className="size-5 text-brand-600" />
          <h2 id="attention-title" className="text-lg font-bold">
            {t.dashboard.attention}
          </h2>
          {needs === 0 && <p className="text-sm text-success">· {t.dashboard.allClear}</p>}
        </div>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {attention.map(([label, value, href, Icon, tone]) => (
            <li key={label}>
              <Link
                href={href}
                className={`group flex h-full flex-col gap-3 rounded-2xl border bg-white p-4 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift ${value > 0 ? 'border-ink-300/60' : 'border-transparent opacity-80'}`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`grid size-10 place-items-center rounded-xl bg-gradient-to-br text-white shadow-sm ${TONES[tone]}`}
                  >
                    <Icon className="size-5" />
                  </span>
                  <ArrowRightIcon className="size-4 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
                </div>
                <div>
                  <p className="font-display text-2xl font-extrabold tabular-nums">{value}</p>
                  <p className="text-sm text-ink-500">{label}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Revenue over the week. */}
        <section className="rounded-3xl border border-ink-300/60 bg-white p-5 shadow-card lg:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold">{t.dashboard.week}</h2>
            <p className="text-sm text-ink-500">
              {format(t.dashboard.weekTotal, { amount: formatInr(weekTotal) })}
              {best.revenuePaise > 0 &&
                ` · ${format(t.dashboard.bestDay, { day: dayLabel(best.date) })}`}
            </p>
          </div>
          <div className="mt-6 flex h-48 items-end gap-2 sm:gap-4" aria-hidden="true">
            {s.week.map((d) => {
              const pct = Math.max(d.revenuePaise ? 4 : 1.5, (d.revenuePaise / max) * 100);
              const isBest = d.date === best.date && d.revenuePaise > 0;
              return (
                <div
                  key={d.date}
                  className="group relative flex h-full flex-1 flex-col justify-end"
                >
                  <div
                    className={`mx-auto w-full max-w-12 rounded-t-xl bg-gradient-to-t transition-all group-hover:opacity-90 ${
                      isBest ? 'from-brand-600 to-brand-400' : 'from-accent-600/80 to-accent-500/50'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                  <span className="pointer-events-none absolute -top-10 left-1/2 z-10 hidden -translate-x-1/2 rounded-lg bg-ink-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow-lg group-hover:block">
                    {formatInr(d.revenuePaise)} · {format(t.dashboard.ordersCount, { n: d.orders })}
                  </span>
                </div>
              );
            })}
          </div>
          <div
            className="mt-2 flex gap-2 border-t border-ink-100 pt-2 text-xs text-ink-500 sm:gap-4"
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
        </section>

        {/* Open shipments by status. */}
        <section className="rounded-3xl border border-ink-300/60 bg-white p-5 shadow-card">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">{t.dashboard.openShipments}</h2>
            <Link
              href="/admin/orders"
              className="text-sm font-semibold text-brand-700 hover:underline"
            >
              {t.dashboard.open}
            </Link>
          </div>
          {!s.openShipments.length && (
            <p className="mt-4 text-sm text-ink-500">{t.dashboard.nothingOpen}</p>
          )}
          <ul className="mt-4 space-y-3 text-sm">
            {s.openShipments.map((o) => (
              <li key={o.status}>
                <Link href={`/admin/orders?status=${o.status}` as Route} className="group block">
                  <div className="flex justify-between">
                    <span className="font-medium group-hover:text-brand-700">
                      {(t.orders.shipmentStatus as Record<string, string>)[o.status] ?? o.status}
                    </span>
                    <span className="font-semibold tabular-nums">{o.count}</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-400 to-brand-600"
                      style={{ width: `${Math.max(4, (o.count / openTotal) * 100)}%` }}
                    />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Shortcuts. */}
      <section aria-labelledby="quick-title" className="space-y-3">
        <h2 id="quick-title" className="text-lg font-bold">
          {t.dashboard.quick}
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {quick.map(([label, href, Icon]) => (
            <li key={href}>
              <Link
                href={href}
                className="group flex h-full flex-col items-start gap-3 rounded-2xl border border-ink-300/60 bg-white p-4 shadow-card transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lift"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-600 group-hover:text-white">
                  <Icon className="size-5" />
                </span>
                <span className="text-sm font-semibold">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
