import {
  adminSchools,
  defaultRange,
  FUNNEL_DEVICES,
  FUNNEL_STEPS,
  type FunnelDevice,
  funnelReport,
  type StepCounts,
} from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const F = t.funnel;
const input = 'rounded-md border border-ink-300 px-3 py-1.5';
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

function StepsTable({ rows, label }: { rows: ({ label: string } & StepCounts)[]; label: string }) {
  return (
    <div className="-mx-2 overflow-x-auto px-2">
      <table className="w-full min-w-[40rem] text-sm">
        <thead>
          <tr>
            <th className="min-w-[10rem] text-left">{label}</th>
            {FUNNEL_STEPS.map((s) => (
              <th key={s} className="text-right whitespace-nowrap">
                {F.steps[s]}
              </th>
            ))}
            <th className="text-right">%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              {FUNNEL_STEPS.map((s) => (
                <td key={s} className="text-right tabular-nums">
                  {r[s]}
                </td>
              ))}
              <td className="text-right font-semibold tabular-nums">
                {r.visit ? pct(r.paid / r.visit) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Shopping funnel (D-192): visit → product → cart → checkout → ordered, by device and school. */
export default async function FunnelPage({ searchParams }: PageProps<'/admin/funnel'>) {
  const { ctx } = await pageAdmin();
  const sp = await searchParams;
  const d = defaultRange();
  const range = { from: one(sp.from) || d.from, to: one(sp.to) || d.to };
  const device = (FUNNEL_DEVICES as readonly string[]).includes(one(sp.device))
    ? (one(sp.device) as FunnelDevice)
    : null;
  const schoolId = one(sp.school) || null;
  const [r, schools] = await Promise.all([
    funnelReport(ctx, range, { device, schoolId }),
    adminSchools(ctx),
  ]);
  const top = r.steps[0]!.sessions || 1;
  const conversion = r.steps[0]!.sessions ? r.steps[4]!.sessions / r.steps[0]!.sessions : 0;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{F.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{F.hint}</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="text-sm">
          <span className="block text-ink-700">{t.reports.from}</span>
          <input type="date" name="from" defaultValue={range.from} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{t.reports.to}</span>
          <input type="date" name="to" defaultValue={range.to} className={input} />
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{F.device}</span>
          <select name="device" defaultValue={device ?? ''} className={input}>
            <option value="">{F.anyDevice}</option>
            {FUNNEL_DEVICES.map((v) => (
              <option key={v} value={v}>
                {F.devices[v]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="block text-ink-700">{F.school}</span>
          <select name="school" defaultValue={schoolId ?? ''} className={input}>
            <option value="">{F.anySchool}</option>
            {schools.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="rounded-md bg-brand-600 px-4 py-1.5 text-sm font-semibold text-white"
        >
          {F.show}
        </button>
      </form>

      <Card>
        {r.steps[0]!.sessions === 0 ? (
          <p className="text-sm text-ink-500" data-testid="funnel-empty">
            {F.empty}
          </p>
        ) : (
          <div className="space-y-3" data-testid="funnel-steps">
            {r.steps.map((s) => (
              <div
                key={s.step}
                className="grid grid-cols-[10rem_1fr_9rem] items-center gap-3 text-sm"
              >
                <span className="font-medium">{F.steps[s.step]}</span>
                <span className="h-7 overflow-hidden rounded-lg bg-ink-100">
                  <span
                    className={`flex h-full items-center rounded-lg px-2 text-xs font-bold text-white ${
                      s.step === r.biggestDrop ? 'bg-rose-500' : 'bg-brand-600'
                    }`}
                    style={{ width: `${Math.max(4, (s.sessions / top) * 100)}%` }}
                  >
                    {s.sessions}
                  </span>
                </span>
                <span className="text-xs text-ink-500">
                  {s.fromPrev === null ? '' : format(F.fromPrev, { pct: pct(s.fromPrev) })}
                </span>
              </div>
            ))}
            <p className="pt-2 text-sm font-semibold">
              {format(F.conversion, { pct: pct(conversion) })}
            </p>
            {r.biggestDrop ? (
              <p className="text-sm text-rose-700" data-testid="funnel-drop">
                {format(F.biggestDrop, { step: F.steps[r.biggestDrop] })}
              </p>
            ) : null}
          </div>
        )}
      </Card>

      {r.steps[0]!.sessions > 0 && (
        <div className="grid min-w-0 gap-6">
          <Card className="min-w-0">
            <CardTitle>{F.byDevice}</CardTitle>
            <StepsTable
              label={F.device}
              rows={r.byDevice.map((x) => ({ ...x, label: F.devices[x.device] }))}
            />
          </Card>
          <Card className="min-w-0">
            <CardTitle>{F.bySchool}</CardTitle>
            <StepsTable
              label={F.school}
              rows={r.bySchool.map((x) => ({ ...x, label: x.schoolName ?? F.noSchool }))}
            />
          </Card>
          <Card className="min-w-0">
            <CardTitle>{F.byDay}</CardTitle>
            <StepsTable label={F.day} rows={r.byDay.map((x) => ({ ...x, label: x.day }))} />
          </Card>
        </div>
      )}
    </div>
  );
}
