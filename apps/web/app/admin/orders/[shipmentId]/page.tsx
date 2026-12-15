import { notFound } from 'next/navigation';
import { shipmentDetail, transferPartners } from '@gk/core';
import { ShipmentPanel } from '@/components/fulfilment/shipment-panel';
import { orNotFound, pageAdmin } from '@/server/admin-page';

export default async function AdminShipmentPage({
  params,
}: PageProps<'/admin/orders/[shipmentId]'>) {
  const { shipmentId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(shipmentId)) notFound();
  const { ctx } = await pageAdmin();
  const [v, locations] = await Promise.all([
    orNotFound(shipmentDetail(ctx.db, ctx.actor, shipmentId)),
    transferPartners(ctx.db),
  ]);
  return (
    <ShipmentPanel
      v={v}
      context="admin"
      stores={locations.map((l) => ({ id: l.id, name: `${l.name} (${l.code})` }))}
    />
  );
}
