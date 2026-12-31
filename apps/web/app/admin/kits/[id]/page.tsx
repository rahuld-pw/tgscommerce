import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { adminCategories, adminKit, adminSchools, adminTerms, DomainError } from '@gk/core';
import { Card } from '@gk/ui';
import { archiveProductAction, saveKit } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { KitForm } from '@/components/admin/kit-form';
import { ImageManager } from '@/components/admin/image-manager';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';

export default async function EditKitPage({ params }: PageProps<'/admin/kits/[id]'>) {
  await classesReady();
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const data = await adminKit(ctx, id).catch((e: unknown) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  const [cats, schools, terms] = await Promise.all([
    adminCategories(ctx),
    adminSchools(ctx),
    adminTerms(ctx),
  ]);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl font-semibold">{data.product.name}</h1>
        <span className="text-ink-700">
          {formatInr(data.sku.pricePaise)}{' '}
          <span className="text-sm text-ink-500 line-through">{formatInr(data.sku.mrpPaise)}</span>
        </span>
        {data.product.status === 'active' && (
          <Link
            href={`/kits/${data.product.slug}` as Route}
            className="text-sm text-brand-700 hover:underline"
          >
            View in store ↗
          </Link>
        )}
      </div>
      <Card className="max-w-3xl">
        <AdminForm action={saveKit}>
          <KitForm
            terms={terms}
            categories={cats.map((c) => ({ value: c.id, label: c.path }))}
            schools={schools.map((s) => ({ value: s.id, label: s.name }))}
            v={{
              productId: data.product.id,
              product: data.product,
              skuCode: data.sku.skuCode,
              mrpPaise: data.sku.mrpPaise,
              pricePaise: data.sku.pricePaise,
              kit: data.kit,
              // Main school first, then the others (D-185).
              schoolIds: [
                ...(data.kit.schoolId ? [data.kit.schoolId] : []),
                ...data.schoolIds.filter((id) => id !== data.kit.schoolId),
              ],
              components: data.components,
              termIds: data.termIds,
            }}
          />
        </AdminForm>
      </Card>
      <div className="max-w-3xl">
        <ImageManager
          productId={data.product.id}
          images={data.images}
          hint={t.admin.kitImagesHint}
        />
      </div>
      {data.product.status !== 'archived' && (
        <AdminForm
          action={archiveProductAction.bind(null, data.product.id)}
          submitLabel={t.admin.archive}
          variant="danger"
          className="flex gap-3"
        >
          {null}
        </AdminForm>
      )}
    </div>
  );
}
