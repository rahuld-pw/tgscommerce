import type { PartnerDashboard as Data } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import { ReportTable } from '@/components/reports/report-table';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const P = t.growth.partner;

function Tile({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div
      className={`rounded-2xl p-4 shadow-sm ring-1 ${
        accent
          ? 'bg-gradient-to-br from-brand-600 to-brand-800 text-white ring-brand-700'
          : 'bg-white ring-ink-200'
      }`}
    >
      <p className={`text-xs font-medium ${accent ? 'text-brand-100' : 'text-ink-500'}`}>{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
    </div>
  );
}

/** School partner dashboard (D-132): totals only, never a parent's details. */
export function PartnerDashboardView({
  data,
  rangeForm,
}: {
  data: Data;
  rangeForm: React.ReactNode;
}) {
  const max = Math.max(1, ...data.byClass.map((c) => c.netSalesPaise));
  return (
    <div className="space-y-6" data-testid="partner-dashboard">
      <div>
        <h1 className="text-2xl font-semibold">{P.title}</h1>
        <p className="mt-1 text-sm text-ink-500">
          {format(P.intro, { school: `${data.school.name}, ${data.school.city}` })}
        </p>
      </div>
      {rangeForm}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label={P.netSales} value={formatInr(data.netSalesPaise)} accent />
        <Tile label={P.families} value={String(data.families)} />
        <Tile label={P.orders} value={String(data.orders)} />
        <Tile label={P.units} value={String(data.units)} />
        <Tile label={P.preorders} value={String(data.openPreorders)} />
        <Tile
          label={format(P.share, { pct: data.school.partnerShareBp / 100 })}
          value={formatInr(data.partnerSharePaise)}
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardTitle className="mb-4">{P.byClass}</CardTitle>
          {data.byClass.length === 0 ? (
            <p className="text-sm text-ink-500">{t.reports.empty}</p>
          ) : (
            <ul className="space-y-2.5">
              {data.byClass.map((c) => (
                <li key={c.grade} className="text-sm">
                  <div className="mb-1 flex justify-between gap-2">
                    <span className="font-medium">{gradeLabel(c.grade)}</span>
                    <span className="tabular-nums text-ink-700">
                      {formatInr(c.netSalesPaise)} · {c.families} {P.families.toLowerCase()}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700"
                      style={{ width: `${Math.round((c.netSalesPaise / max) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="min-w-0">
          <CardTitle className="mb-4">{P.completion}</CardTitle>
          <ReportTable report={data.completion} hide={['school']} />
        </Card>
      </div>
    </div>
  );
}

/** Date range form for the dashboard (GET). */
export function RangeForm({
  from,
  to,
  schools,
  schoolId,
}: {
  from: string;
  to: string;
  schools?: { id: string; name: string }[];
  schoolId: string;
}) {
  const input = 'rounded-lg border border-ink-300 px-3 py-1.5 text-sm';
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      {schools && schools.length > 1 && (
        <label className="text-sm">
          <span className="block text-ink-700">{P.choose}</span>
          <select name="school" defaultValue={schoolId} className={input}>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="text-sm">
        <span className="block text-ink-700">{t.reports.from}</span>
        <input type="date" name="from" defaultValue={from} className={input} />
      </label>
      <label className="text-sm">
        <span className="block text-ink-700">{t.reports.to}</span>
        <input type="date" name="to" defaultValue={to} className={input} />
      </label>
      <button
        type="submit"
        className="rounded-lg bg-ink-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-ink-700"
      >
        {t.reports.show}
      </button>
    </form>
  );
}
