import Link from 'next/link';
import { backorderDemand, reorderReport } from '@gk/core';
import { ReorderTable } from '@/components/inventory/reorder-table';
import { format, t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';
import { db } from '@/server/db';

export default async function StoreReorderPage({ params }: PageProps<'/store/[loc]/reorder'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  // reorderReport checks the user works at this store.
  const rows = await reorderReport(ctx, { locationId: loc });
  // Paid back-orders waiting for stock here (D-160): receiving these fills them, oldest first.
  const waiting = await backorderDemand(db(), { locationId: loc });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.inventory.reorder}</h1>
      {waiting.length > 0 && (
        <section className="space-y-2" data-testid="backorders">
          <h2 className="text-lg font-semibold">{t.inventory.backorders}</h2>
          <p className="text-sm text-ink-700">{t.inventory.backordersHint}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-ink-500">
                <th className="py-1">{t.inventory.backorderItem}</th>
                <th className="py-1 text-right">{t.inventory.backorderUnits}</th>
                <th className="py-1 text-right">{t.inventory.backorderOrders}</th>
              </tr>
            </thead>
            <tbody>
              {waiting.map((w) => (
                <tr key={w.skuId} className="border-t border-ink-100">
                  <td className="py-1">
                    <Link href={`/store/${loc}/sku/${w.skuId}`} className="underline">
                      {w.skuCode}
                    </Link>{' '}
                    {w.title}
                  </td>
                  <td className="py-1 text-right font-medium">{w.units}</td>
                  <td className="py-1 text-right">
                    {format(t.inventory.backorderSince, {
                      n: w.shipments,
                      date: new Date(w.oldest).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        timeZone: 'Asia/Kolkata',
                      }),
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <ReorderTable rows={rows} skuHref={(r) => `/store/${loc}/sku/${r.skuId}`} />
    </div>
  );
}
