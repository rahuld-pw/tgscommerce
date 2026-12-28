import { adminProducts, can } from '@gk/core';
import { bulkDeleteProductsAction } from '@/app/admin/actions';
import { PAGE_SIZES, ProductTable } from '@/components/admin/product-table';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function KitsAdminPage({ searchParams }: PageProps<'/admin/kits'>) {
  const { ctx } = await pageAdmin();
  const sp = await searchParams;
  const q = typeof sp.q === 'string' ? sp.q : undefined;
  const page = Number(sp.page) || 1;
  const want = Number(sp.size);
  const size = (PAGE_SIZES as readonly number[]).includes(want) ? want : PAGE_SIZES[0];
  const { rows, total, pageSize } = await adminProducts(ctx, {
    q,
    type: 'kit',
    page,
    pageSize: size,
  });
  return (
    <ProductTable
      title={t.admin.kits}
      newHref="/admin/kits/new"
      base="/admin/kits"
      rows={rows}
      total={total}
      page={page}
      pageSize={pageSize}
      q={q}
      bulkDelete={
        can(ctx.actor, 'catalog.delete') ? bulkDeleteProductsAction.bind(null, 'kit') : undefined
      }
    />
  );
}
