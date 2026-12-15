import { transferDetail } from '@gk/core';
import { TransferView } from '@/components/inventory/transfer-view';
import { orNotFound, pageStore } from '@/server/admin-page';

export default async function StoreTransferPage({
  params,
}: PageProps<'/store/[loc]/transfers/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageStore();
  return <TransferView detail={await orNotFound(transferDetail(ctx, id))} />;
}
