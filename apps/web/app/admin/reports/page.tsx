import Link from 'next/link';
import type { Route } from 'next';
import { adminLocations, DomainError, type Report } from '@gk/core';
import { Button } from '@gk/ui';
import { ReportTable } from '@/components/reports/report-table';
import { t } from '@/lib/i18n';
import { orNotFound, pageAdmin } from '@/server/admin-page';
import {
  loadReport,
  REPORT_KINDS,
  readReportParams,
  reportQuery,
  UNDATED,
  WITH_LOCATION,
} from '@/server/reports';

const GROUPS = ['day', 'location', 'category', 'school'] as const;
const input = 'rounded-md border border-ink-300 px-3 py-1.5';

export default async function ReportsPage({ searchParams }: PageProps<'/admin/reports'>) {
  const p = readReportParams(await searchParams);
  const { ctx } = await pageAdmin();
  const [result, locations] = await Promise.all([
    orNotFound(
      loadReport(ctx, p).then(
        (report): { report: Report } | { error: string } => ({ report }),
        (e: unknown) => {
          if (e instanceof DomainError && e.code === 'invalid') return { error: e.message };
          throw e;
        },
      ),
    ),
    adminLocations(ctx),
  ]);
  const dated = !UNDATED.includes(p.kind);
  const withLocation = WITH_LOCATION.includes(p.kind);
  const tab = (kind: (typeof REPORT_KINDS)[number]) =>
    `/admin/reports?${reportQuery({ ...p, kind, locationId: null })}` as Route;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.reports.title}</h1>
      <nav className="flex flex-wrap gap-2" aria-label={t.reports.title}>
        {REPORT_KINDS.map((k) => (
          <Link
            key={k}
            href={tab(k)}
            aria-current={k === p.kind ? 'page' : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${
              k === p.kind ? 'border-brand-700 bg-brand-50 text-brand-700' : 'border-ink-300'
            }`}
          >
            {t.reports.kinds[k]}
          </Link>
        ))}
      </nav>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="kind" value={p.kind} />
        {dated && (
          <>
            <label className="text-sm">
              <span className="block text-ink-700">{t.reports.from}</span>
              <input type="date" name="from" defaultValue={p.from} className={input} />
            </label>
            <label className="text-sm">
              <span className="block text-ink-700">{t.reports.to}</span>
              <input type="date" name="to" defaultValue={p.to} className={input} />
            </label>
          </>
        )}
        {p.kind === 'sales' && (
          <label className="text-sm">
            <span className="block text-ink-700">{t.reports.kinds.sales}</span>
            <select name="group" defaultValue={p.group} className={input}>
              {GROUPS.map((g) => (
                <option key={g} value={g}>
                  {t.reports.salesBy[g]}
                </option>
              ))}
            </select>
          </label>
        )}
        {withLocation && (
          <label className="text-sm">
            <span className="block text-ink-700">{t.reports.location}</span>
            <select name="location" defaultValue={p.locationId ?? ''} className={input}>
              <option value="">{t.reports.allLocations}</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {p.kind === 'dead' && (
          <label className="text-sm">
            <span className="block text-ink-700">{t.reports.days}</span>
            <input
              type="number"
              name="days"
              min={1}
              max={730}
              defaultValue={p.days}
              className={`${input} w-24`}
            />
          </label>
        )}
        {p.kind === 'forecast' && (
          <label className="text-sm">
            <span className="block text-ink-700">{t.reports.growth}</span>
            <input
              type="number"
              name="growth"
              min={-90}
              max={500}
              defaultValue={p.growth}
              className={`${input} w-24`}
            />
          </label>
        )}
        <Button type="submit" variant="secondary">
          {t.reports.show}
        </Button>
        <a
          href={`/admin/reports/csv?${reportQuery(p)}`}
          className="text-sm text-brand-700 underline"
          data-testid="report-csv"
        >
          {t.reports.downloadCsv}
        </a>
      </form>
      <p className="text-sm text-ink-500">
        {t.reports.notes[p.kind]} {dated && t.reports.rangeNote}
      </p>
      {'error' in result ? (
        <p role="alert" className="text-sm text-danger">
          {result.error}
        </p>
      ) : (
        <ReportTable report={result.report} hide={['locationId']} />
      )}
    </div>
  );
}
