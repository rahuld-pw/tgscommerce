import { returnsQueue } from '@gk/core';
import { ReturnsTable } from '@/components/fulfilment/returns-table';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StoreReturnsPage({ params }: PageProps<'/store/[loc]/returns'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const rows = await returnsQueue(ctx.db, ctx.actor, { locationId: loc });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.fulfilment.returnsTitle}</h1>
      <ReturnsTable rows={rows} basePath={`/store/${loc}/orders`} />
    </div>
  );
}
