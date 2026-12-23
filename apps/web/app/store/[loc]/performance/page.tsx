import { agentPerformance, defaultRange, DomainError, storePerformance } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { ReportTable } from '@/components/reports/report-table';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

const P = t.performance;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const input = 'rounded-xl border border-ink-300 bg-white px-3 py-2 text-sm';

/** A store manager's view of their own store and its agents (D-171). */
export default async function StorePerformancePage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/performance'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const { ctx } = await pageStore();
  const def = defaultRange();
  const pick = (k: string, d: string) => {
    const v = sp[k];
    return typeof v === 'string' && DATE.test(v) ? v : d;
  };
  const range = { from: pick('from', def.from), to: pick('to', def.to) };
  let reports;
  try {
    reports = await Promise.all([
      storePerformance(ctx, range, { locationId: loc }),
      agentPerformance(ctx, range, { locationId: loc }),
    ]);
  } catch (e) {
    if (e instanceof DomainError && e.code === 'forbidden')
      return (
        <Card>
          <p className="text-sm text-ink-500">{P.managersOnly}</p>
        </Card>
      );
    throw e;
  }
  const [store, agents] = reports;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{P.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{P.intro}</p>
      </div>
      <form className="flex flex-wrap items-end gap-3" method="get">
        <label className="space-y-1 text-sm">
          <span className="block font-medium text-ink-700">{t.reports.from}</span>
          <input type="date" name="from" defaultValue={range.from} className={input} />
        </label>
        <label className="space-y-1 text-sm">
          <span className="block font-medium text-ink-700">{t.reports.to}</span>
          <input type="date" name="to" defaultValue={range.to} className={input} />
        </label>
        <button
          type="submit"
          className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
        >
          {t.reports.show}
        </button>
      </form>
      <Card className="space-y-3" data-testid="store-performance">
        <CardTitle>{P.title}</CardTitle>
        <ReportTable report={store} hide={['location']} />
        <p className="text-xs text-ink-500">{t.reports.notes.storeperf}</p>
      </Card>
      <Card className="space-y-3" data-testid="agent-performance">
        <CardTitle>{P.agents}</CardTitle>
        <ReportTable report={agents} hide={['location']} />
        <p className="text-xs text-ink-500">{t.reports.notes.agentperf}</p>
      </Card>
    </div>
  );
}
