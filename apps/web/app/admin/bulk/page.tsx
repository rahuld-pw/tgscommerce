import Link from 'next/link';
import { adminBulkQuotes, listInstitutionAccounts } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { BULK_TONE } from '@/components/bulk/bulk-lines';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';

const B = t.bulk;
const TABS = [
  ['open', B.tabOpen],
  ['due', B.tabDue],
  ['all', B.tabAll],
] as const;

/** Bulk quote requests and the institutions' credit accounts (D-180). */
export default async function AdminBulkPage({ searchParams }: PageProps<'/admin/bulk'>) {
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? 'open';
  const { ctx } = await pageAdmin();
  const [rows, accounts] = await Promise.all([
    adminBulkQuotes(ctx, { status: tab }),
    listInstitutionAccounts(ctx),
  ]);
  return (
    <div className="space-y-6" data-testid="admin-bulk">
      <div>
        <h1 className="text-2xl font-semibold">{B.adminTitle}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{B.adminIntro}</p>
      </div>
      <div className="flex gap-4 text-sm">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={`/admin/bulk?tab=${k}` as never}
            className={k === tab ? 'font-semibold text-brand-700' : 'text-ink-500'}
          >
            {label}
          </Link>
        ))}
      </div>
      <Card>
        {!rows.length ? (
          <p className="text-sm text-ink-500">{B.mineNone}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{B.quote}</th>
                  <th>{B.institutionCol}</th>
                  <th>{B.status}</th>
                  <th className="text-right">{B.units}</th>
                  <th className="text-right">{B.value}</th>
                  <th>{B.created}</th>
                  <th className="text-right">{B.dueCol}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-ink-100" data-testid="admin-bulk-row">
                    <td className="py-2">
                      <Link
                        href={`/admin/bulk/${r.id}` as never}
                        className="font-medium text-brand-700 hover:underline"
                      >
                        {r.quoteNo}
                      </Link>
                    </td>
                    <td>{r.institutionName}</td>
                    <td>
                      <Badge tone={BULK_TONE[r.status]}>{B.statuses[r.status]}</Badge>
                      {r.overdue && (
                        <Badge tone="danger" className="ml-1">
                          {B.overdue}
                        </Badge>
                      )}
                    </td>
                    <td className="text-right">{r.units}</td>
                    <td className="text-right">
                      {r.quotedPaise != null ? formatInr(r.quotedPaise) : '—'}
                    </td>
                    <td>{dateTime(r.createdAt)}</td>
                    <td className="text-right">
                      {r.duePaise > 0 ? `${formatInr(r.duePaise)} · ${r.dueOn ?? ''}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card>
        <CardTitle className="mb-2">{B.accounts}</CardTitle>
        <p className="mb-3 text-sm text-ink-500">{B.accountsIntro}</p>
        {!accounts.length ? (
          <p className="text-sm text-ink-500">{B.accountsNone}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="credit-accounts">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{B.accountName}</th>
                  <th>{B.contact}</th>
                  <th className="text-right">{B.creditLimit}</th>
                  <th className="text-right">{B.creditDays}</th>
                  <th className="text-right">{B.outstanding}</th>
                  <th className="text-right">{B.availableCredit}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.userId} className="border-t border-ink-100">
                    <td className="py-2">
                      {a.name}
                      {a.gstin && <span className="block text-xs text-ink-500">{a.gstin}</span>}
                    </td>
                    <td>{[a.phone, a.email].filter(Boolean).join(' · ')}</td>
                    <td className="text-right">{formatInr(a.creditLimitPaise)}</td>
                    <td className="text-right">{a.creditDays}</td>
                    <td className="text-right">{formatInr(a.outstandingPaise)}</td>
                    <td className="text-right">{formatInr(a.availablePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
