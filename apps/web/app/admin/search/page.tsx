import Link from 'next/link';
import type { Route } from 'next';
import { listSearchSynonyms, searchReport, type SearchReportRow } from '@gk/core';
import { Card, CardTitle, Input, Label } from '@gk/ui';
import { deleteSearchSynonymAction, saveSearchSynonymAction } from '@/app/admin/search-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const S = t.searchWords;

function QueryTable({
  rows,
  empty,
  fix,
}: {
  rows: SearchReportRow[];
  empty: string;
  fix?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-ink-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-ink-500">
            <th className="py-1">{S.query}</th>
            <th className="text-right">{S.searches}</th>
            <th className="text-right">{S.zero}</th>
            <th className="text-right">{S.results}</th>
            <th>{S.lastDay}</th>
            {fix && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.query} className="border-t border-ink-100" data-testid="search-query-row">
              <td className="py-1">
                <Link
                  href={`/search?q=${encodeURIComponent(r.query)}` as Route}
                  className="text-brand-700 underline"
                >
                  {r.query}
                </Link>
              </td>
              <td className="text-right">{r.searches}</td>
              <td className="text-right">{r.zeroResults}</td>
              <td className="text-right">{r.lastResults}</td>
              <td>{r.lastDay}</td>
              {fix && (
                <td className="text-right">
                  <Link
                    href={
                      `/admin/search?term=${encodeURIComponent(r.query.split(' ')[0] ?? '')}#add` as Route
                    }
                    className="text-xs text-brand-700 underline"
                  >
                    {S.fix}
                  </Link>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Search words and the search log (D-176). */
export default async function AdminSearchPage({ searchParams }: PageProps<'/admin/search'>) {
  const sp = await searchParams;
  const term = typeof sp.term === 'string' ? sp.term.slice(0, 40) : '';
  const { ctx } = await pageAdmin();
  const [words, report] = await Promise.all([
    listSearchSynonyms(ctx),
    searchReport(ctx, { days: 30 }),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{S.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{S.intro}</p>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-3" data-testid="search-nothing">
          <CardTitle>{S.nothing}</CardTitle>
          <QueryTable rows={report.nothing} empty={S.nothingNone} fix />
        </Card>
        <Card className="space-y-3">
          <CardTitle>{S.top}</CardTitle>
          <QueryTable rows={report.top} empty={S.topNone} />
        </Card>
      </div>
      <Card className="space-y-4" id="add">
        <CardTitle>{S.own}</CardTitle>
        <AdminForm action={saveSearchSynonymAction} submitLabel={S.add} resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
            <div className="space-y-1">
              <Label htmlFor="sw-term">{S.term}</Label>
              <Input id="sw-term" name="term" required maxLength={40} defaultValue={term} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="sw-syn">{S.synonyms}</Label>
              <Input id="sw-syn" name="synonyms" required maxLength={400} />
              <p className="text-xs text-ink-500">{S.synonymsHint}</p>
            </div>
          </div>
        </AdminForm>
        {words.own.length ? (
          <ul className="divide-y divide-ink-100 text-sm" data-testid="search-words">
            {words.own.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className="font-semibold">{w.term}</span> → {w.synonyms.join(', ')}
                </span>
                <AdminForm
                  action={deleteSearchSynonymAction}
                  submitLabel={S.remove}
                  variant="secondary"
                  className="flex items-center gap-2"
                >
                  <input type="hidden" name="id" value={w.id} />
                </AdminForm>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">{S.noneOwn}</p>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-ink-700">{S.builtin}</summary>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {words.builtin.map((w) => (
              <li key={w.term}>
                <span className="font-semibold">{w.term}</span> → {w.synonyms.join(', ')}
              </li>
            ))}
          </ul>
        </details>
      </Card>
    </div>
  );
}
