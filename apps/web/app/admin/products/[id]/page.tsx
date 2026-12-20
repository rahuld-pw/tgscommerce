import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { adminCategories, adminProduct, adminSchools, DomainError } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import {
  archiveProductAction,
  deleteImage,
  saveProduct,
  saveSku,
  toggleSku,
  uploadImage,
} from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, rupees } from '@/components/admin/fields';
import { ProductForm } from '@/components/admin/product-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { storage } from '@/server/services';

export default async function EditProductPage({ params }: PageProps<'/admin/products/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const data = await adminProduct(ctx, id).catch((e: unknown) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  const [cats, schools] = await Promise.all([adminCategories(ctx), adminSchools(ctx)]);
  const { product: p, skus, images } = data;
  const s = storage();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{p.name}</h1>
        {p.status === 'active' && (
          <Link href={`/p/${p.slug}` as Route} className="text-sm text-brand-700 hover:underline">
            View in store ↗
          </Link>
        )}
      </div>
      <Card>
        <AdminForm action={saveProduct}>
          <ProductForm
            categories={cats.map((c) => ({ value: c.id, label: c.path }))}
            schools={schools.map((sc) => ({ value: sc.id, label: sc.name }))}
            p={{ ...p, grades: data.grades, schoolIds: data.schoolIds }}
          />
        </AdminForm>
      </Card>

      <Card>
        <CardTitle className="mb-3">{t.admin.skus}</CardTitle>
        <p className="mb-3 text-xs text-ink-500">
          Options: one per line or separated by “;”, e.g. size=24. Prices are GST-inclusive rupees.
        </p>
        <div className="space-y-3">
          {[...skus, null].map((sku) => (
            <AdminForm
              key={sku?.id ?? 'new'}
              action={saveSku.bind(null, p.id)}
              submitLabel={sku ? t.admin.save : t.admin.addSku}
              resetOnSuccess={!sku}
              className={`grid items-end gap-3 rounded-2xl p-3.5 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-[1.1fr_1.1fr_1.1fr_0.75fr_0.75fr_0.7fr_1fr_auto_auto] ${sku ? (sku.active ? 'bg-ink-100/40 ring-1 ring-ink-300/50' : 'bg-ink-100/70 opacity-70 ring-1 ring-ink-300/50') : 'border-2 border-dashed border-brand-300/70 bg-brand-50/40'}`}
            >
              {sku && <input type="hidden" name="id" value={sku.id} />}
              <Field name="skuCode" label="SKU code" defaultValue={sku?.skuCode} required />
              <Field name="title" label="Title" defaultValue={sku?.title} required />
              <Field
                name="options"
                label="Options"
                defaultValue={
                  sku
                    ? Object.entries(sku.options)
                        .map(([k, v]) => `${k}=${v}`)
                        .join('; ')
                    : ''
                }
              />
              <Field
                name="mrp"
                label={t.admin.mrp}
                defaultValue={rupees(sku?.mrpPaise)}
                inputMode="decimal"
                required
              />
              <Field
                name="price"
                label={t.admin.price}
                defaultValue={rupees(sku?.pricePaise)}
                inputMode="decimal"
                required
              />
              <Field
                name="weightG"
                label="Weight (g)"
                type="number"
                defaultValue={sku?.weightG ?? 0}
              />
              <Field name="barcode" label="Barcode" defaultValue={sku?.barcode} />
              <div>
                <Check name="active" label={t.admin.active} defaultChecked={sku?.active ?? true} />
                <input type="hidden" name="sort" value={sku?.sort ?? skus.length} />
              </div>
            </AdminForm>
          ))}
        </div>
        {skus.some((x) => !x.active) && (
          <ul className="mt-3 space-y-1 text-sm text-ink-500">
            {skus
              .filter((x) => !x.active)
              .map((x) => (
                <li key={x.id}>
                  <AdminForm
                    action={toggleSku.bind(null, x.id, true)}
                    submitLabel={`${t.admin.activate} ${x.skuCode}`}
                    variant="secondary"
                    className="flex gap-2"
                  >
                    {null}
                  </AdminForm>
                </li>
              ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle className="mb-3">{t.admin.images}</CardTitle>
        <ul className="mb-4 flex flex-wrap gap-3">
          {images.map((img) => (
            <li key={img.id} className="w-28 space-y-1 text-xs">
              {/* eslint-disable-next-line @next/next/no-img-element -- storage URLs vary by adapter */}
              <img
                src={s.publicUrl(img.storageKey)}
                alt={img.alt}
                className="h-28 w-28 rounded-md object-cover"
              />
              <AdminForm
                action={deleteImage.bind(null, img.id)}
                submitLabel={t.admin.remove}
                variant="secondary"
                className="space-y-1"
              >
                {null}
              </AdminForm>
            </li>
          ))}
        </ul>
        <AdminForm
          action={uploadImage.bind(null, p.id)}
          submitLabel={t.admin.upload}
          encType="multipart/form-data"
          resetOnSuccess
        >
          <Grid>
            <div className="space-y-1">
              <label htmlFor="f-file" className="text-sm font-medium">
                Image (JPEG, PNG, WebP, AVIF · max 5 MB)
              </label>
              <input
                id="f-file"
                name="file"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                required
                className="block text-sm"
              />
            </div>
            <Field name="alt" label="Alt text" />
          </Grid>
        </AdminForm>
      </Card>

      {p.status !== 'archived' && (
        <AdminForm
          action={archiveProductAction.bind(null, p.id)}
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
