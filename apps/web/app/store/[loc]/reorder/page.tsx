import { reorderReport } from '@gk/core';
import { ReorderTable } from '@/components/inventory/reorder-table';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StoreReorderPage({ params }: PageProps<'/store/[loc]/reorder'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const rows = await reorderReport(ctx, { locationId: loc });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.inventory.reorder}</h1>
      <ReorderTable rows={rows} skuHref={(r) => `/store/${loc}/sku/${r.skuId}`} />
    </div>
  );
}
