import type { Metadata } from 'next';
import Link from 'next/link';
import { myBulkQuotes } from '@gk/core';
import { Badge } from '@gk/ui';
import { EmptyState, PageHead } from '@/components/account/page-head';
import { BULK_TONE } from '@/components/bulk/bulk-lines';
import { ReceiptIcon } from '@/components/icons';
import { formatInr, shortDate } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

const B = t.bulk;
export const metadata: Metadata = { title: B.mine, robots: { index: false } };

/** The institution's bulk quotes (D-180). */
export default async function MyBulkQuotesPage() {
  const user = await requireUser('/account/bulk');
  const rows = await myBulkQuotes(db(), user.userId);
  return (
    <div className="space-y-5">
      <PageHead title={B.mine} intro={B.intro} />
      <Link href={'/bulk' as never} className="text-sm font-medium text-brand-700 hover:underline">
        {B.newRequest}
      </Link>
      {!rows.length ? (
        <EmptyState
          icon={ReceiptIcon}
          text={B.mineNone}
          cta={{ href: '/bulk', label: B.newRequest }}
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/account/bulk/${r.id}` as never}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-100 hover:ring-brand-300"
                data-testid="my-bulk-quote"
              >
                <span>
                  <span className="font-semibold">{r.quoteNo}</span> · {r.institutionName}
                  <span className="block text-xs text-ink-500">
                    {shortDate(r.createdAt.slice(0, 10))} · {r.units} {B.units}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {r.quotedPaise != null && (
                    <span className="text-sm font-medium">{formatInr(r.quotedPaise)}</span>
                  )}
                  <Badge tone={BULK_TONE[r.status]}>{B.statuses[r.status]}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
