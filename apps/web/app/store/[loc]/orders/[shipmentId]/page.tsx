import { notFound } from 'next/navigation';
import { shipmentDetail } from '@gk/core';
import { ShipmentPanel } from '@/components/fulfilment/shipment-panel';
import { courierPanelData } from '@/server/fulfilment';
import { orNotFound, pageStore } from '@/server/admin-page';

export default async function StoreShipmentPage({
  params,
}: PageProps<'/store/[loc]/orders/[shipmentId]'>) {
  const { loc, shipmentId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(shipmentId)) notFound();
  const { ctx, user } = await pageStore();
  const v = await orNotFound(shipmentDetail(ctx.db, ctx.actor, shipmentId));
  if (v.locationId !== loc) notFound();
  const courier = await courierPanelData(v, user);
  return (
    <ShipmentPanel
      v={v}
      context="store"
      pickupDesk={`/store/${loc}/pickup`}
      courier={courier.options}
    />
  );
}
