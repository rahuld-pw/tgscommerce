import Link from 'next/link';
import type { Route } from 'next';
import { getBrand } from '@gk/core';
import { Card } from '@gk/ui';
import { deleteBrandAction, saveBrandAction } from '@/app/admin/brands-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { BrandForm } from '@/components/admin/brand-form';
import { t } from '@/lib/i18n';
import { orNotFound, pageAdmin } from '@/server/admin-page';
import { storage } from '@/server/services';

const B = t.brands;

export default async function AdminBrandPage({ params }: PageProps<'/admin/brands/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const b = await orNotFound(getBrand(ctx, id));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={'/admin/brands' as Route} className="text-sm text-brand-700 hover:underline">
          ← {B.title}
        </Link>
        <h1 className="text-2xl font-semibold">{b.name}</h1>
        {b.active && b.products > 0 && (
          <Link
            href={`/search?brand=${b.slug}&mode=any` as Route}
            className="text-sm text-brand-700 hover:underline"
          >
            {B.viewProducts} ({b.products}) ↗
          </Link>
        )}
      </div>
      <Card className="max-w-3xl">
        <AdminForm action={saveBrandAction} submitLabel={B.save} encType="multipart/form-data">
          <BrandForm b={b} logoUrl={b.logoKey ? storage().publicUrl(b.logoKey) : null} />
        </AdminForm>
      </Card>
      <Card className="max-w-3xl space-y-2">
        <p className="text-sm text-ink-500">{B.deleteHint}</p>
        <AdminForm action={deleteBrandAction} submitLabel={B.delete} variant="danger">
          <input type="hidden" name="id" value={b.id} />
        </AdminForm>
      </Card>
    </div>
  );
}
