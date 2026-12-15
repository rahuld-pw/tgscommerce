import { reorderReport } from '@gk/core';
import { ReorderTable } from '@/components/inventory/reorder-table';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function AdminReorderPage() {
  const { ctx } = await pageAdmin();
  const rows = await reorderReport(ctx);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t.inventory.reorder}</h1>
        <a href="/admin/inventory/reorder/csv" className="text-sm text-brand-700 hover:underline">
          {t.inventory.downloadCsv}
        </a>
      </div>
      <ReorderTable
        rows={rows}
        showLocation
        skuHref={(r) => `/store/${r.locationId}/sku/${r.skuId}`}
      />
    </div>
  );
}
