import { writeOffReport } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { dateTime } from '@/lib/inventory-format';
import { pageAdmin } from '@/server/admin-page';

const W = t.writeOffs;
const thisMonth = () =>
  new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);

/** Approved write-offs per month, by reason and store, at cost (D-179). */
export default async function AdminWriteOffsPage({ searchParams }: PageProps<'/admin/write-offs'>) {
  const sp = await searchParams;
  const month =
    typeof sp.month === 'string' && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : thisMonth();
  const { ctx } = await pageAdmin();
  const r = await writeOffReport(ctx, { month });
  return (
    <div className="space-y-6" data-testid="admin-write-offs">
      <div>
        <h1 className="text-2xl font-semibold">{W.report}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{W.intro}</p>
      </div>
      <form className="flex items-end gap-2">
        <label className="text-sm">
          <span className="mb-1 block text-ink-600">{W.month}</span>
          <input
            type="month"
            name="month"
            defaultValue={month}
            className="rounded-lg border border-ink-200 px-2 py-1.5"
          />
        </label>
        <button type="submit" className="rounded-lg bg-ink-900 px-3 py-1.5 text-sm text-white">
          {W.show}
        </button>
      </form>
      {!r.rows.length ? (
        <p className="text-sm text-ink-500">{W.none}</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardTitle className="mb-3">{W.byReason}</CardTitle>
              <table className="w-full text-sm">
                <tbody>
                  {r.byReason.map((x) => (
                    <tr key={x.reason} className="border-t border-ink-100">
                      <td className="py-1.5">{W.reasons[x.reason]}</td>
                      <td className="text-right">{x.units}</td>
                      <td className="text-right">{formatInr(x.valuePaise)}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-ink-300 font-semibold">
                    <td className="py-1.5">{W.total}</td>
                    <td className="text-right">{r.totalUnits}</td>
                    <td className="text-right" data-testid="write-off-total">
                      {formatInr(r.totalPaise)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </Card>
            <Card>
              <CardTitle className="mb-3">{W.byStore}</CardTitle>
              <table className="w-full text-sm">
                <tbody>
                  {r.byLocation.map((x) => (
                    <tr key={x.locationId} className="border-t border-ink-100">
                      <td className="py-1.5">{x.locationName}</td>
                      <td className="text-right">{x.units}</td>
                      <td className="text-right">{formatInr(x.valuePaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-ink-500">
                    <th className="py-1">{W.when}</th>
                    <th>{W.store}</th>
                    <th>{W.item}</th>
                    <th className="text-right">{W.units}</th>
                    <th>{W.reason}</th>
                    <th className="text-right">{W.value}</th>
                    <th>{W.by}</th>
                    <th>{W.decidedBy}</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((x) => (
                    <tr key={x.id} className="border-t border-ink-100">
                      <td className="py-2">{dateTime(x.decidedAt ?? x.createdAt)}</td>
                      <td>{x.locationName}</td>
                      <td>
                        {x.title}
                        <span className="block text-xs text-ink-500">{x.skuCode}</span>
                      </td>
                      <td className="text-right">{x.quantity}</td>
                      <td>
                        {W.reasons[x.reason]}
                        {x.note && <span className="block text-xs text-ink-500">{x.note}</span>}
                      </td>
                      <td className="text-right">
                        {x.valuePaise != null ? formatInr(x.valuePaise) : '—'}
                      </td>
                      <td>{x.requestedByName ?? '—'}</td>
                      <td>{x.decidedByName ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
