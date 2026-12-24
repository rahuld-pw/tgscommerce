import type { BalanceSuggestion } from '@gk/core';
import { acceptBalanceAction } from '@/app/actions/balance';
import { AdminForm } from '@/components/admin/admin-form';
import { format, t } from '@/lib/i18n';

const B = t.balance;
const cover = (d: number | null) => (d === null ? B.noSales : String(d));

/** Suggested store-to-store moves (D-175); each card becomes one transfer. */
export function BalanceList({
  panel,
  suggestions,
  lookbackDays,
  targetDays,
}: {
  panel: 'admin' | 'store';
  suggestions: BalanceSuggestion[];
  lookbackDays: number;
  targetDays: number;
}) {
  if (!suggestions.length) return <p className="text-sm text-ink-500">{B.none}</p>;
  return (
    <div className="space-y-4">
      {suggestions.map((s) => (
        <section
          key={`${s.fromLocationId}-${s.toLocationId}`}
          className="space-y-3 rounded-2xl bg-white p-4 shadow-soft ring-1 ring-ink-100"
          data-testid="balance-move"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-ink-900">
              {format(B.move, { from: s.fromName, to: s.toName })}
            </h2>
            <span className="text-sm text-ink-500">
              {s.city} · {format(B.units, { n: s.units })}
            </span>
          </div>
          <AdminForm action={acceptBalanceAction.bind(null, panel)} submitLabel={B.create}>
            <input type="hidden" name="from" value={s.fromLocationId} />
            <input type="hidden" name="to" value={s.toLocationId} />
            <input type="hidden" name="lookback" value={lookbackDays} />
            <input type="hidden" name="target" value={targetDays} />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-ink-500">
                    <th className="py-1">{B.item}</th>
                    <th className="text-right">{B.fromHas}</th>
                    <th className="text-right">{B.toHas}</th>
                    <th className="text-right">{B.toSells}</th>
                    <th className="text-right">{B.cover}</th>
                    <th className="text-right">{B.send}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.lines.map((l) => (
                    <tr
                      key={l.skuId}
                      className="border-t border-ink-100"
                      data-testid="balance-line"
                    >
                      <td className="py-2">
                        <span className="font-medium text-ink-900">{l.title}</span>
                        <span className="block text-xs text-ink-500">
                          {l.skuCode} · {B.reasons[l.reason]}
                          {l.to.backorder > 0 && ` · ${format(B.owed, { n: l.to.backorder })}`}
                        </span>
                      </td>
                      <td className="text-right">{l.from.free}</td>
                      <td className="text-right">{l.to.free}</td>
                      <td className="text-right">{l.to.soldPerWeek}</td>
                      <td className="text-right">
                        {cover(l.from.coverDays)} → {cover(l.to.coverDays)}
                      </td>
                      <td className="text-right">
                        <input
                          type="number"
                          name={`qty:${l.skuId}`}
                          min={0}
                          max={l.quantity}
                          defaultValue={l.quantity}
                          aria-label={`${B.send} ${l.skuCode}`}
                          className="w-20 rounded-lg border border-ink-300 px-2 py-1 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </AdminForm>
        </section>
      ))}
    </div>
  );
}

/** Look-back and target fields (GET), shared by both pages. */
export function BalanceOptionsForm({
  lookbackDays,
  targetDays,
}: {
  lookbackDays: number;
  targetDays: number;
}) {
  const input = 'w-24 rounded-xl border border-ink-300 bg-white px-3 py-2 text-sm';
  return (
    <form method="get" className="flex flex-wrap items-end gap-3">
      <label className="space-y-1 text-sm">
        <span className="block font-medium text-ink-700">{B.lookback}</span>
        <input
          type="number"
          name="lookback"
          min={7}
          max={120}
          defaultValue={lookbackDays}
          className={input}
        />
      </label>
      <label className="space-y-1 text-sm">
        <span className="block font-medium text-ink-700">{B.target}</span>
        <input
          type="number"
          name="target"
          min={3}
          max={90}
          defaultValue={targetDays}
          className={input}
        />
      </label>
      <button
        type="submit"
        className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white"
      >
        {B.show}
      </button>
    </form>
  );
}

/** Read and clamp the page's options. */
export function balanceOptions(sp: Record<string, string | string[] | undefined>) {
  const n = (k: string, d: number, lo: number, hi: number) => {
    const v = Number(sp[k]);
    return Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  };
  return { lookbackDays: n('lookback', 28, 7, 120), targetDays: n('target', 21, 3, 90) };
}
