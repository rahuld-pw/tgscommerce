import type { Metadata } from 'next';
import Link from 'next/link';
import { institutionAccount, myBulkQuote } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { acceptBulkAction, cancelBulkAction } from '@/app/actions/bulk';
import { InlineForm } from '@/components/account/inline-form';
import { PageHead } from '@/components/account/page-head';
import { BULK_TONE, BulkLines } from '@/components/bulk/bulk-lines';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { orNotFound } from '@/server/admin-page';
import { PdfLink } from '@/components/pdf-link';

const B = t.bulk;
export const metadata: Metadata = { title: B.quote, robots: { index: false } };

/** One bulk quote: see the prices, accept it (places the order) or cancel the request. */
export default async function MyBulkQuotePage({
  params,
  searchParams,
}: PageProps<'/account/bulk/[id]'>) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await requireUser(`/account/bulk/${id}`);
  const [q, account] = await Promise.all([
    orNotFound(myBulkQuote(db(), user.userId, id)),
    institutionAccount(db(), user.userId),
  ]);
  const due = q.orderId && q.onAccount && q.totals ? q.totals.totalPaise - q.paidPaise : 0;
  return (
    <div className="space-y-5" data-testid="my-bulk-detail">
      <PageHead title={`${B.quote} ${q.quoteNo}`} />
      {typeof sp.requested === 'string' && (
        <p role="status" className="rounded-2xl bg-green-50 p-3 text-sm text-success">
          {format(B.requested, { no: q.quoteNo })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={BULK_TONE[q.status]} data-testid="bulk-status">
          {B.statuses[q.status]}
        </Badge>
        <span className="text-sm text-ink-600">{q.institutionName}</span>
        {q.gstin && <span className="text-sm text-ink-600">GSTIN {q.gstin}</span>}
        {q.validUntil && q.status === 'quoted' && (
          <span className="text-sm text-ink-600">
            {format(B.validUntil, { date: q.validUntil })}
          </span>
        )}
      </div>
      <Card>
        <BulkLines q={q} />
      </Card>
      {q.adminNote && <p className="rounded-2xl bg-ink-100/50 p-3 text-sm">{q.adminNote}</p>}
      {q.status === 'quoted' && (
        <Card className="space-y-3">
          <p className="text-sm">
            {q.onAccount && account
              ? format(B.payOnAccount, { days: account.creditDays })
              : B.payAtStore}
          </p>
          {q.locationName && (
            <p className="text-sm text-ink-600">
              {format(B.acceptHint, { store: q.locationName })}
            </p>
          )}
          <InlineForm action={acceptBulkAction.bind(null, q.id)} submitLabel={B.accept} />
        </Card>
      )}
      {q.orderNo && (
        <p className="text-sm">
          <Link
            href={`/orders/${q.orderNo}` as never}
            className="font-medium text-brand-700 hover:underline"
          >
            {format(B.orderLink, { no: q.orderNo })}
          </Link>
          {due > 0 && q.dueOn && (
            <span className="ml-3 text-ink-700">
              {format(B.due, { amount: formatInr(due), date: q.dueOn })}
            </span>
          )}
          {q.paidPaise > 0 && (
            <span className="ml-3 text-success">
              {format(B.paid, { amount: formatInr(q.paidPaise) })}
            </span>
          )}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        {q.totals && (
          <PdfLink
            href={`/account/bulk/${q.id}/pdf`}
            name={B.pdf}
            className="text-sm font-medium text-brand-700 hover:underline"
          />
        )}
        {(q.status === 'requested' || q.status === 'quoted') && (
          <InlineForm
            action={cancelBulkAction.bind(null, q.id)}
            submitLabel={B.cancel}
            variant="secondary"
          />
        )}
      </div>
    </div>
  );
}
