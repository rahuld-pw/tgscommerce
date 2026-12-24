import Link from 'next/link';
import { counterSales } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { CounterScreen } from '@/components/counter/counter-screen';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';

const C = t.counter;
const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** Walk-in sales at the store counter (D-173). */
export default async function CounterPage({ params }: PageProps<'/store/[loc]/counter'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const day = await orNotFound(counterSales(ctx, loc, today));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{C.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-ink-500">{C.intro}</p>
        </div>
        <Link
          href={`/store/${loc}/counter/labels`}
          className="rounded-xl border border-ink-300 bg-white px-4 py-2 text-sm font-medium"
        >
          {C.labels}
        </Link>
      </div>
      <CounterScreen locationId={loc} />
      <Card className="space-y-3" data-testid="counter-today">
        <CardTitle>{C.today}</CardTitle>
        <p className="text-sm text-ink-500">
          {format(C.todayTotals, {
            n: day.rows.length,
            cash: formatInr(day.cashPaise),
            upi: formatInr(day.upiPaise),
          })}
        </p>
        {day.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{C.time}</th>
                  <th>{C.billNo}</th>
                  <th className="text-right">{C.items}</th>
                  <th className="text-right">{C.amount}</th>
                  <th>{C.paidBy}</th>
                  <th>{C.cashier}</th>
                  <th>{C.customer}</th>
                </tr>
              </thead>
              <tbody>
                {day.rows.map((r) => (
                  <tr key={r.orderId} className="border-t border-ink-100">
                    <td className="py-1">{time.format(new Date(r.placedAt))}</td>
                    <td>
                      <a
                        href={`/api/v1/orders/${r.orderNo}/shipments/${r.shipmentId}/invoice`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-brand-700 underline"
                      >
                        {r.orderNo}
                      </a>
                    </td>
                    <td className="text-right">{r.items}</td>
                    <td className="text-right">{formatInr(r.totalPaise)}</td>
                    <td>{r.method === 'upi' ? `${C.upi} ${r.reference ?? ''}` : C.cash}</td>
                    <td>{r.cashier ?? '—'}</td>
                    <td>{r.customer ?? C.walkIn}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-ink-500">{C.todayNone}</p>
        )}
      </Card>
    </div>
  );
}
