import { canAtLocation, listTransfers, transferPartners } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { TransferRequestForm } from '@/components/inventory/transfer-request-form';
import { TransfersTable } from '@/components/inventory/transfers-table';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StoreTransfersPage({ params }: PageProps<'/store/[loc]/transfers'>) {
  const { loc } = await params;
  const { ctx } = await pageStore();
  const [rows, partners] = await Promise.all([
    listTransfers(ctx, { locationId: loc }),
    transferPartners(ctx.db),
  ]);
  const manager = canAtLocation(ctx.actor, loc, 'manager');
  const warehouse = partners.find((p) => p.type === 'central_warehouse' && p.id !== loc);
  const base = `/store/${loc}/transfers`;
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t.inventory.transfers}</h1>
      <TransfersTable rows={rows} basePath={base} />
      {manager && (
        <Card>
          <CardTitle>{t.inventory.request}</CardTitle>
          <div className="mt-3">
            <TransferRequestForm
              partners={partners}
              defaultFrom={warehouse?.id}
              defaultTo={loc}
              basePath={base}
            />
          </div>
        </Card>
      )}
    </div>
  );
}
