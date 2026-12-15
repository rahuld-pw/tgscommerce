import Link from 'next/link';
import type { Route } from 'next';
import { listTransfers, transferPartners } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { TransferRequestForm } from '@/components/inventory/transfer-request-form';
import { TransfersTable } from '@/components/inventory/transfers-table';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const FILTERS = ['open', 'requested', 'approved', 'dispatched', 'received', 'cancelled'] as const;

export default async function AdminTransfersPage({ searchParams }: PageProps<'/admin/transfers'>) {
  const sp = await searchParams;
  const status = FILTERS.find((f) => f === sp.status);
  const { ctx } = await pageAdmin();
  const [rows, partners] = await Promise.all([
    listTransfers(ctx, { status }),
    transferPartners(ctx.db),
  ]);
  const warehouse = partners.find((p) => p.type === 'central_warehouse');
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t.inventory.transfers}</h1>
      <nav className="flex flex-wrap gap-3 text-sm" aria-label="Filter">
        <Link href="/admin/transfers" className={!status ? 'font-semibold' : 'text-brand-700'}>
          All
        </Link>
        {FILTERS.map((f) => (
          <Link
            key={f}
            href={`/admin/transfers?status=${f}` as Route}
            className={status === f ? 'font-semibold' : 'text-brand-700'}
          >
            {f === 'open' ? t.inventory.openTransfers : t.inventory.status[f]}
          </Link>
        ))}
      </nav>
      <TransfersTable rows={rows} basePath="/admin/transfers" />
      <Card>
        <CardTitle>{t.inventory.request}</CardTitle>
        <div className="mt-3">
          <TransferRequestForm
            partners={partners}
            defaultFrom={warehouse?.id}
            basePath="/admin/transfers"
          />
        </div>
      </Card>
    </div>
  );
}
