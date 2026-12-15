import Link from 'next/link';
import type { Route } from 'next';
import { inventorySummary } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { reconcileAction } from '@/app/actions/inventory';
import { AdminForm } from '@/components/admin/admin-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function AdminInventoryPage() {
  const { ctx } = await pageAdmin();
  const rows = await inventorySummary(ctx);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t.inventory.title}</h1>
        <nav className="flex gap-4 text-sm">
          <Link href="/admin/inventory/reorder" className="text-brand-700 hover:underline">
            {t.inventory.reorder}
          </Link>
          <Link href="/admin/inventory/movements" className="text-brand-700 hover:underline">
            {t.inventory.movements}
          </Link>
          <Link href="/admin/transfers" className="text-brand-700 hover:underline">
            {t.inventory.transfers}
          </Link>
        </nav>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="inventory-summary">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1 pr-3">{t.inventory.location}</th>
              <th className="pr-3 text-right">{t.inventory.skus}</th>
              <th className="pr-3 text-right">{t.inventory.units}</th>
              <th className="pr-3 text-right">{t.inventory.reserved}</th>
              <th className="pr-3 text-right">{t.inventory.inTransit}</th>
              <th className="pr-3 text-right">{t.inventory.lowStock}</th>
              <th className="pr-3 text-right">{t.inventory.openTransfers}</th>
              <th className="pr-3 text-right">{t.inventory.openCounts}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.locationId} className="border-t border-ink-100">
                <td className="py-1 pr-3">
                  <span className="font-medium">{r.code}</span> {r.name}
                </td>
                <td className="pr-3 text-right tabular-nums">{r.skus}</td>
                <td className="pr-3 text-right tabular-nums">{r.units}</td>
                <td className="pr-3 text-right tabular-nums">{r.reserved}</td>
                <td className="pr-3 text-right tabular-nums">{r.inTransitIn}</td>
                <td
                  className={`pr-3 text-right tabular-nums ${r.lowStock ? 'font-semibold text-warning' : ''}`}
                >
                  {r.lowStock}
                </td>
                <td className="pr-3 text-right tabular-nums">{r.pendingTransfers}</td>
                <td className="pr-3 text-right tabular-nums">{r.openCounts}</td>
                <td>
                  <Link
                    href={`/store/${r.locationId}` as Route}
                    className="text-brand-700 hover:underline"
                  >
                    {t.inventory.openInStore}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Card>
        <CardTitle>{t.inventory.reconcile}</CardTitle>
        <AdminForm
          action={reconcileAction}
          submitLabel={t.inventory.reconcile}
          className="mt-3 space-y-3"
        >
          <p className="text-sm text-ink-700">
            Compares every stock level with the sum of its ledger entries, and in-transit stock with
            dispatched transfers. Read only. It also runs nightly at 02:30.
          </p>
        </AdminForm>
      </Card>
    </div>
  );
}
