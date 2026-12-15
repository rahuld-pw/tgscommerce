import { adminShipments } from '@gk/core';
import { QueueFilters } from '@/components/fulfilment/queue-filters';
import { ShipmentTable } from '@/components/fulfilment/shipment-table';
import { readFilter } from '@/lib/fulfilment-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function AdminOrdersPage({ searchParams }: PageProps<'/admin/orders'>) {
  const sp = await searchParams;
  const status = readFilter(sp.status);
  const q = typeof sp.q === 'string' ? sp.q.slice(0, 60) : '';
  const { ctx } = await pageAdmin();
  const rows = await adminShipments(ctx.db, ctx.actor, { status, q });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.fulfilment.orders}</h1>
      <QueueFilters basePath="/admin/orders" status={status} q={q} />
      <ShipmentTable rows={rows} basePath="/admin/orders" showLocation />
    </div>
  );
}
