import { storeQueue } from '@gk/core';
import { QueueFilters } from '@/components/fulfilment/queue-filters';
import { ShipmentTable } from '@/components/fulfilment/shipment-table';
import { readFilter } from '@/lib/fulfilment-format';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StoreOrdersPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/orders'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const status = readFilter(sp.status);
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 60) : '';
  const { ctx } = await pageStore();
  const rows = await storeQueue(ctx.db, ctx.actor, loc, { status, q });
  const base = `/store/${loc}/orders`;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.fulfilment.queue}</h1>
      <QueueFilters basePath={base} status={status} q={q} />
      <ShipmentTable rows={rows} basePath={base} />
    </div>
  );
}
