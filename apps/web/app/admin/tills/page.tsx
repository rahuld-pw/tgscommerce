import Link from 'next/link';
import type { Route } from 'next';
import { tillOverview } from '@gk/core';
import { Badge, Card } from '@gk/ui';
import { reviewTillAction } from '@/app/actions/till';
import { AdminForm } from '@/components/admin/admin-form';
import { Field } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const T = t.till;
const A = t.till.admin;
const TONE = { balanced: 'success', short: 'danger', over: 'warning' } as const;
const signed = (n: number) => (n > 0 ? `+${formatInr(n)}` : formatInr(n));

/** Every store's end-of-day close for the last two weeks (D-162). */
export default async function AdminTillsPage({ searchParams }: PageProps<'/admin/tills'>) {
  const sp = await searchParams;
  const all = sp.show === 'all';
  const { ctx } = await pageAdmin();
  const rows = await tillOverview(ctx, { days: 14, onlyProblems: !all });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{A.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{A.intro}</p>
      </div>
      <div className="flex gap-2 text-sm">
        <Link
          className={!all ? 'font-semibold text-brand-700' : 'text-ink-500 underline'}
          href={'/admin/tills' as Route}
        >
          {A.onlyProblems}
        </Link>
        <span aria-hidden="true">·</span>
        <Link
          className={all ? 'font-semibold text-brand-700' : 'text-ink-500 underline'}
          href={'/admin/tills?show=all' as Route}
        >
          {A.all}
        </Link>
      </div>
      <Card>
        {rows.length === 0 ? (
          <p className="text-sm text-ink-500">{A.nothing}</p>
        ) : (
          <table data-testid="till-overview">
            <thead>
              <tr>
                <th>{T.date}</th>
                <th>{A.store}</th>
                <th>{T.result}</th>
                <th>{T.cashDiff}</th>
                <th>{T.upiDiff}</th>
                <th>{T.note}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const c = r.close;
                const takings = r.expected
                  ? r.expected.cashPaise + r.expected.upiPaise + r.expected.codPaise
                  : 0;
                return (
                  <tr key={`${r.locationId}-${r.date}`}>
                    <td>{r.date}</td>
                    <td>
                      {r.locationName}{' '}
                      <span className="text-xs text-ink-500">{r.locationCode}</span>
                    </td>
                    <td>
                      {c ? (
                        <Badge tone={TONE[c.status]}>{T.statuses[c.status]}</Badge>
                      ) : r.missing ? (
                        <Badge tone="danger">{A.missing}</Badge>
                      ) : (
                        <Badge tone="neutral">{A.open}</Badge>
                      )}
                    </td>
                    <td className="tabular-nums">
                      {c ? signed(c.cashDiffPaise) : takings ? formatInr(takings) : '—'}
                    </td>
                    <td className="tabular-nums">{c ? signed(c.upiDiffPaise) : '—'}</td>
                    <td className="text-sm text-ink-500">
                      {c?.note ?? ''}
                      {c?.reviewedAt ? (
                        <p className="text-xs">
                          {format(A.reviewed, { name: c.reviewedByName ?? '—' })}
                          {c.reviewNote ? `: ${c.reviewNote}` : ''}
                        </p>
                      ) : null}
                    </td>
                    <td>
                      {c && c.status !== 'balanced' && !c.reviewedAt ? (
                        <AdminForm
                          action={reviewTillAction.bind(null, c.id)}
                          submitLabel={A.review}
                          variant="secondary"
                          className="flex items-end gap-2"
                        >
                          <Field name="reviewNote" label={A.reviewNote} />
                        </AdminForm>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
