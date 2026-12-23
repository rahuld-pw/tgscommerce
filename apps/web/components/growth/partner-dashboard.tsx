import type { PartnerDashboard as Data } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import {
  BookIcon,
  ChartIcon,
  CheckIcon,
  ClockIcon,
  PinIcon,
  ReceiptIcon,
  SchoolIcon,
  ShieldIcon,
  UserIcon,
} from '@/components/icons';
import { ReportTable } from '@/components/reports/report-table';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

const P = t.growth.partner;

type IconType = (p: React.SVGProps<SVGSVGElement>) => React.ReactNode;

function Tile({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  icon: IconType;
  tone: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-300/60">
      <span
        className={`grid size-10 place-items-center rounded-2xl bg-gradient-to-br ${tone} text-white shadow-sm`}
      >
        <Icon className="size-5" />
      </span>
      <p className="mt-3 font-display text-2xl font-extrabold text-ink-900 tabular-nums">{value}</p>
      <p className="text-xs font-medium text-ink-500">{label}</p>
    </div>
  );
}

const day = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(`${iso}T00:00:00+05:30`));

/** School partner dashboard (D-132, D-148): totals only, never a parent's details. */
export function PartnerDashboardView({
  data,
  rangeForm,
}: {
  data: Data;
  rangeForm: React.ReactNode;
}) {
  const max = Math.max(1, ...data.byClass.map((c) => c.netSalesPaise));
  const totalFamilies = Math.max(1, data.families);
  return (
    <div className="space-y-6" data-testid="partner-dashboard">
      <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-ink-900 via-accent-900 to-accent-700 p-6 text-white shadow-card sm:p-8">
        <span
          aria-hidden="true"
          className="absolute -top-24 -right-16 size-72 rounded-full bg-white/10 blur-3xl"
        />
        <div className="relative flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 space-y-2">
            <p className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.14em] text-white/70 uppercase">
              <SchoolIcon className="size-4" />
              {P.title}
            </p>
            <h1 className="font-display text-3xl font-extrabold text-white sm:text-4xl">
              {data.school.name}
            </h1>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/80">
              <span className="inline-flex items-center gap-1.5">
                <PinIcon className="size-4" />
                {data.school.city}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ClockIcon className="size-4" />
                {day(data.range.from)} – {day(data.range.to)}
              </span>
            </p>
            <p className="inline-flex max-w-xl items-start gap-2 pt-1 text-xs text-white/70">
              <ShieldIcon className="mt-0.5 size-4 shrink-0" />
              {format(P.intro, { school: data.school.name })}
            </p>
          </div>
          <div className="rounded-3xl bg-white/10 px-5 py-4 ring-1 ring-white/20 backdrop-blur">
            <p className="text-xs font-semibold text-white/70">{P.netSales}</p>
            <p className="font-display text-3xl font-extrabold tabular-nums">
              {formatInr(data.netSalesPaise)}
            </p>
            {data.school.partnerShareBp > 0 && (
              <p className="mt-1 text-xs text-white/80">
                {format(P.share, { pct: data.school.partnerShareBp / 100 })}:{' '}
                <span className="font-bold text-white">{formatInr(data.partnerSharePaise)}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {rangeForm}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile
          label={P.families}
          value={String(data.families)}
          icon={UserIcon}
          tone="from-brand-500 to-brand-700"
        />
        <Tile
          label={P.orders}
          value={String(data.orders)}
          icon={ReceiptIcon}
          tone="from-accent-500 to-accent-700"
        />
        <Tile
          label={P.units}
          value={String(data.units)}
          icon={BookIcon}
          tone="from-emerald-500 to-emerald-700"
        />
        <Tile
          label={P.preorders}
          value={String(data.openPreorders)}
          icon={ClockIcon}
          tone="from-sky-500 to-sky-700"
        />
      </div>

      <div className="space-y-6">
        <Card>
          <CardTitle className="mb-4 flex items-center gap-2">
            <ChartIcon className="size-5 text-brand-600" />
            {P.byClass}
          </CardTitle>
          {data.byClass.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink-300 px-4 py-8 text-center text-sm text-ink-500">
              {t.reports.empty}
            </p>
          ) : (
            <ul className="space-y-3.5">
              {data.byClass.map((c) => (
                <li key={c.grade} className="text-sm">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink-900">{gradeLabel(c.grade)}</span>
                    <span className="font-semibold text-ink-900 tabular-nums">
                      {formatInr(c.netSalesPaise)}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-400 to-accent-600"
                      style={{
                        width: `${Math.max(3, Math.round((c.netSalesPaise / max) * 100))}%`,
                      }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-ink-500 tabular-nums">
                    {c.families} {P.families.toLowerCase()} ·{' '}
                    {Math.round((c.families / totalFamilies) * 100)}% · {c.units}{' '}
                    {P.units.toLowerCase()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="min-w-0">
          <CardTitle className="mb-4 flex items-center gap-2">
            <CheckIcon className="size-5 text-success" />
            {P.completion}
          </CardTitle>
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
  const input =
    'h-10 rounded-full border border-ink-300 bg-white px-4 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none';
  return (
    <form
      method="get"
      className="flex flex-wrap items-end gap-3 rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-300/60"
    >
      {schools && schools.length > 1 && (
        <label className="min-w-0 text-sm">
          <span className="mb-1 block text-xs font-semibold text-ink-700">{P.choose}</span>
          <select name="school" defaultValue={schoolId} className={`${input} max-w-full`}>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="text-sm">
        <span className="mb-1 block text-xs font-semibold text-ink-700">{t.reports.from}</span>
        <input type="date" name="from" defaultValue={from} className={input} />
      </label>
      <label className="text-sm">
        <span className="mb-1 block text-xs font-semibold text-ink-700">{t.reports.to}</span>
        <input type="date" name="to" defaultValue={to} className={input} />
      </label>
      <button
        type="submit"
        className="h-10 rounded-full bg-brand-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
      >
        {t.reports.show}
      </button>
    </form>
  );
}
