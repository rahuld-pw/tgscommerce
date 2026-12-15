import Link from 'next/link';
import type { Route } from 'next';
import { refundsQueue } from '@gk/core';
import { Badge } from '@gk/ui';
import { markRefundPaidAction, retryRefundAction } from '@/app/actions/fulfilment';
import { AdminForm } from '@/components/admin/admin-form';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';

type RefundStatus = keyof typeof t.orders.refundStatus;

export default async function AdminRefundsPage({ searchParams }: PageProps<'/admin/refunds'>) {
  const sp = await searchParams;
  const all = sp.status === 'all';
  const { ctx } = await pageAdmin();
  const rows = await refundsQueue(ctx.db, ctx.actor, { status: all ? 'all' : 'open' });
  return (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">{t.fulfilment.refundsTitle}</h1>
        {!all && (
          <Link
            href={'/admin/refunds?status=all' as Route}
            className="text-sm text-brand-700 underline"
          >
            {t.fulfilment.showAll}
          </Link>
        )}
      </div>
      {!rows.length && <p className="text-sm text-ink-500">{t.fulfilment.none}</p>}
      <ul className="space-y-3" data-testid="refunds">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md border border-ink-300 p-3 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-medium">
                {r.orderNo} · {formatInr(r.amountPaise)}
              </p>
              <Badge tone={r.status === 'processed' ? 'success' : 'warning'}>
                {r.method === 'manual' && r.status !== 'processed'
                  ? t.orders.refundManual
                  : (t.orders.refundStatus[r.status as RefundStatus] ?? r.status)}
              </Badge>
            </div>
            <p className="text-ink-700">
              {r.reason} · {dateTime(r.createdAt)} ·{' '}
              {format(t.fulfilment.attempts, { n: r.attempts })}
            </p>
            {r.lastError && (
              <p className="text-danger">
                {t.fulfilment.lastError}: {r.lastError}
              </p>
            )}
            {r.status !== 'processed' && r.method === 'manual' && (
              <AdminForm
                action={markRefundPaidAction}
                className="mt-2 space-y-2"
                submitLabel={t.fulfilment.markPaid}
              >
                <input type="hidden" name="refundId" value={r.id} />
                <input
                  name="note"
                  required
                  minLength={3}
                  aria-label={t.fulfilment.paidNote}
                  placeholder={t.fulfilment.paidNote}
                  className="w-full rounded-md border border-ink-300 px-3 py-1.5"
                />
              </AdminForm>
            )}
            {r.status !== 'processed' && r.method === 'provider' && (
              <AdminForm
                action={retryRefundAction}
                className="mt-2"
                variant="secondary"
                submitLabel={t.fulfilment.retry}
              >
                <input type="hidden" name="refundId" value={r.id} />
              </AdminForm>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
