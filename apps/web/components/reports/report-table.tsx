import type { Report, ReportColumn, ReportValue } from '@gk/core';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';

const NUMERIC = new Set(['int', 'paise', 'pct', 'hours', 'minutes']);
const label = (key: string) => (t.reports.columns as Record<string, string>)[key] ?? key;

function cell(c: ReportColumn, v: ReportValue): string {
  if (v === null || v === undefined) return '—';
  switch (c.kind) {
    case 'paise':
      return formatInr(Number(v));
    case 'int':
      return Number(v).toLocaleString('en-IN');
    case 'pct':
      return `${Number(v).toFixed(1)}%`;
    case 'hours':
      return `${Number(v).toFixed(1)} h`;
    case 'minutes':
      return `${Number(v).toFixed(1)} min`;
    default:
      return String(v);
  }
}

/** A report as a table, with a totals row for int and money columns. */
export function ReportTable({ report, hide = [] }: { report: Report; hide?: string[] }) {
  const cols = report.columns.filter((c) => !hide.includes(c.key));
  if (!report.rows.length) return <p className="text-sm text-ink-500">{t.reports.empty}</p>;
  return (
    <div className="overflow-x-auto rounded-md border border-ink-300">
      <table className="w-full text-sm" data-testid="report-table">
        <thead className="bg-ink-50 text-left">
          <tr>
            {cols.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`px-3 py-2 font-medium ${NUMERIC.has(c.kind) ? 'text-right' : ''}`}
              >
                {label(c.key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((r, i) => (
            <tr key={i} className="border-t border-ink-200">
              {cols.map((c) => (
                <td
                  key={c.key}
                  className={`px-3 py-1.5 ${NUMERIC.has(c.kind) ? 'text-right tabular-nums' : c.kind === 'date' || c.key === 'group' ? 'whitespace-nowrap' : ''}`}
                >
                  {cell(c, r[c.key] ?? null)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-ink-300 font-medium">
            {cols.map((c, i) => (
              <td
                key={c.key}
                className={`px-3 py-2 ${NUMERIC.has(c.kind) ? 'text-right tabular-nums' : ''}`}
              >
                {c.key in report.totals
                  ? cell(c, report.totals[c.key]!)
                  : i === 0
                    ? t.reports.total
                    : ''}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
