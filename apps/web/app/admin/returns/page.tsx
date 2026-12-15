import { returnsQueue } from '@gk/core';
import { ReturnsTable } from '@/components/fulfilment/returns-table';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function AdminReturnsPage() {
  const { ctx } = await pageAdmin();
  const rows = await returnsQueue(ctx.db, ctx.actor);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.fulfilment.returnsTitle}</h1>
      <ReturnsTable rows={rows} basePath="/admin/orders" showLocation />
    </div>
  );
}
