import Link from 'next/link';
import type { Route } from 'next';
import { courierQueue, type CourierQueueFilter } from '@gk/core';
import { Badge } from '@gk/ui';
import { shipmentTone } from '@/lib/fulfilment-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';
import { shipping } from '@/server/services';

const FILTERS: CourierQueueFilter[] = ['ndr', 'rto', 'transit', 'stuck'];
const c = t.fulfilment.courier;

/** NDR / RTO queue (SPEC §9.4): courier shipments that need an admin's eye. */
export default async function AdminCouriersPage({ searchParams }: PageProps<'/admin/couriers'>) {
  const sp = await searchParams;
  const filter = FILTERS.includes(sp.f as CourierQueueFilter)
    ? (sp.f as CourierQueueFilter)
    : 'ndr';
  const { ctx } = await pageAdmin();
  const rows = await courierQueue(ctx.db, ctx.actor, filter);
  const real = (await shipping()).list
    .map((p) => p.name)
    .filter((n) => n !== 'fake' && n !== 'manual');
  return (
    <div className="space-y-4">
      <section
        className="rounded-2xl border border-ink-200 bg-white p-4 text-sm"
        data-testid="courier-accounts"
      >
        <h2 className="font-semibold">{c.accountsTitle}</h2>
        <p className="mt-1 text-ink-700">
          {real.length ? format(c.accountsConnected, { list: real.join(', ') }) : c.accountsNone}
        </p>
        <Link
          href="/admin/integrations"
          className="mt-2 inline-block font-medium text-brand-700 underline"
        >
          {c.accountsManage}
        </Link>
      </section>
      <h1 className="text-2xl font-semibold">{c.queue}</h1>
      <nav className="flex flex-wrap gap-1" aria-label={c.queue}>
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/admin/couriers?f=${f}` as Route}
            aria-current={f === filter ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${f === filter ? 'border-brand-600 bg-brand-50 font-medium' : 'border-ink-300'}`}
          >
            {c.queueFilters[f]}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-500">{t.fulfilment.none}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="courier-queue">
            <thead className="text-left text-ink-500">
              <tr>
                <th className="py-1 pr-3">#</th>
                <th className="pr-3">{c.awbCol}</th>
                <th className="pr-3">{t.fulfilment.customer}</th>
                <th className="pr-3">{t.fulfilment.statusLabel}</th>
                <th>{c.lastScan}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className="border-t border-ink-100 align-top"
                  data-testid="courier-row"
                >
                  <td className="py-1 pr-3">
                    <Link
                      href={`/admin/orders/${r.id}` as Route}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {r.shipmentNo}
                    </Link>
                    <span className="block text-xs text-ink-500">
                      {r.locationName}
                      {r.paymentMode === 'cod' ? ' · COD' : ''}
                    </span>
                  </td>
                  <td className="pr-3">
                    {r.awb ?? '—'}
                    <span className="block text-xs text-ink-500">
                      {r.courierName ?? r.provider}
                    </span>
                  </td>
                  <td className="pr-3">
                    {r.customerName}
                    {r.customerPhone && (
                      <span className="block text-xs text-ink-500">{r.customerPhone}</span>
                    )}
                  </td>
                  <td className="pr-3">
                    <Badge tone={shipmentTone(r.status)}>{t.orders.shipmentStatus[r.status]}</Badge>
                    {r.status === 'ndr' && (
                      <span className="block text-xs text-danger">
                        {format(c.ndr, { n: r.attempts, reason: r.ndrReason ?? '' })}
                      </span>
                    )}
                    {r.ndrAction && r.status === 'ndr' && (
                      <span className="block text-xs text-ink-500">
                        {format(c.ndrAction, {
                          action: c.ndrActions[r.ndrAction as 'reattempt' | 'rto'] ?? r.ndrAction,
                        })}
                      </span>
                    )}
                  </td>
                  <td>
                    {r.lastScan ?? '—'}
                    {r.lastScanAt && (
                      <span className="block text-xs text-ink-500">{dateTime(r.lastScanAt)}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
