import { listPurchaseOrders, supplierPerformance } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { PoTable } from '@/components/inventory/po-table';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const P = t.purchaseOrders;
const pct = (bp: number | null) => (bp == null ? '—' : `${Math.round(bp / 100)}%`);

/** Open purchase orders of every store and how each supplier delivers (D-178). */
export default async function AdminPurchaseOrdersPage() {
  const { ctx } = await pageAdmin();
  const [orders, perf] = await Promise.all([
    listPurchaseOrders(ctx, { status: 'open' }),
    supplierPerformance(ctx, { days: 180 }),
  ]);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{P.adminTitle}</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-500">{P.intro}</p>
      </div>
      <Card>
        <CardTitle className="mb-3">{P.list}</CardTitle>
        <PoTable
          rows={orders}
          showStore
          hrefBase={(r) => `/store/${r.locationId}/purchase-orders/${r.id}`}
        />
      </Card>
      <Card>
        <CardTitle className="mb-3">{P.performance}</CardTitle>
        {!perf.length ? (
          <p className="text-sm text-ink-500">{P.performanceNone}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="supplier-performance">
              <thead>
                <tr className="text-left text-ink-500">
                  <th className="py-1">{P.supplier}</th>
                  <th className="text-right">{P.orders}</th>
                  <th className="text-right">{P.lateCount}</th>
                  <th className="text-right">{P.avgLead}</th>
                  <th className="text-right">{P.promised}</th>
                  <th className="text-right">{P.onTime}</th>
                  <th className="text-right">{P.fill}</th>
                </tr>
              </thead>
              <tbody>
                {perf.map((p) => (
                  <tr key={p.supplierName} className="border-t border-ink-100">
                    <td className="py-2 font-medium">{p.supplierName}</td>
                    <td className="text-right">{p.orders}</td>
                    <td className="text-right">{p.late}</td>
                    <td className="text-right">{p.avgLeadDays ?? '—'}</td>
                    <td className="text-right">{p.promisedLeadDays ?? '—'}</td>
                    <td className="text-right">{pct(p.onTimeBp)}</td>
                    <td className="text-right">{pct(p.fillBp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
