import { transferDetail } from '@gk/core';
import { TransferView } from '@/components/inventory/transfer-view';
import { orNotFound, pageAdmin } from '@/server/admin-page';

export default async function AdminTransferPage({ params }: PageProps<'/admin/transfers/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  return <TransferView detail={await orNotFound(transferDetail(ctx, id))} />;
}
