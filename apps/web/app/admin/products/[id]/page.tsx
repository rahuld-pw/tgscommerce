import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import {
  adminCategories,
  adminProduct,
  adminProductRelations,
  adminSchools,
  adminTerms,
  brandOptions,
  DomainError,
} from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import {
  addRelationAction,
  archiveProductAction,
  deleteImage,
  removeRelationAction,
  saveProduct,
  saveSku,
  toggleSku,
  uploadImage,
} from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, rupees, Select } from '@/components/admin/fields';
import { ProductForm } from '@/components/admin/product-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { storage, uploadsWillVanish } from '@/server/services';
import { classesReady } from '@/server/classes';

export default async function EditProductPage({ params }: PageProps<'/admin/products/[id]'>) {
  await classesReady();
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const data = await adminProduct(ctx, id).catch((e: unknown) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  const [cats, schools, relations, terms, brands] = await Promise.all([
    adminCategories(ctx),
    adminSchools(ctx),
    adminProductRelations(ctx, id),
    adminTerms(ctx),
    brandOptions(ctx.db),
  ]);
  const r = t.admin.relations;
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
            terms={terms}
            brands={brands.map((b) => ({
              value: b.id,
              label: b.active ? b.name : `${b.name} (${t.brands.hidden})`,
            }))}
            categories={cats.map((c) => ({ value: c.id, label: c.path }))}
            schools={schools.map((sc) => ({ value: sc.id, label: sc.name }))}
            p={{ ...p, grades: data.grades, schoolIds: data.schoolIds, termIds: data.termIds }}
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
              className={`grid items-start gap-x-4 gap-y-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-4 [&>.gk-form-actions]:col-span-full ${sku ? (sku.active ? 'bg-ink-100/40 ring-1 ring-ink-300/50' : 'bg-ink-100/70 opacity-70 ring-1 ring-ink-300/50') : 'border-2 border-dashed border-brand-300/70 bg-brand-50/40'}`}
            >
              {sku && <input type="hidden" name="id" value={sku.id} />}
              <Field name="skuCode" label="SKU code" defaultValue={sku?.skuCode} required />
              <Field name="title" label="Title" defaultValue={sku?.title} required />
              <div className="sm:col-span-2">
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
              </div>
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
              <div className="sm:col-span-2">
                <Field
                  name="backorderDays"
                  label={t.admin.backorderDays}
                  hint={t.admin.backorderDaysHint}
                  type="number"
                  defaultValue={sku?.backorderDays ?? ''}
                />
              </div>
              <div className="self-end pb-2 sm:col-span-2">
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
        {uploadsWillVanish() ? (
          <p
            data-testid="storage-warning"
            className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-danger ring-1 ring-red-600/20"
          >
            {t.admin.uploadsVanish}
          </p>
        ) : null}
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

      <Card data-testid="product-relations">
        <CardTitle className="mb-1">{r.title}</CardTitle>
        <p className="mb-4 text-sm text-ink-500">{r.hint}</p>
        <div className="mb-4 grid gap-4 md:grid-cols-2">
          {(['cross_sell', 'related'] as const).map((kind) => {
            const links = relations.links.filter((l) => l.kind === kind);
            return (
              <div key={kind} className="rounded-2xl bg-ink-100/40 p-3.5 ring-1 ring-ink-300/50">
                <h3 className="mb-2 text-sm font-semibold text-ink-900">
                  {kind === 'cross_sell' ? r.crossSell : r.related}
                </h3>
                {links.length === 0 ? (
                  <p className="text-sm text-ink-500">{r.none}</p>
                ) : (
                  <ul className="space-y-1.5">
                    {links.map((l) => (
                      <li
                        key={l.productId}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-1.5 text-sm ring-1 ring-ink-300/50"
                      >
                        <span className="min-w-0 truncate">
                          {l.name}
                          {l.status !== 'active' && (
                            <span className="ml-1 text-xs text-ink-500">({r.inactive})</span>
                          )}
                        </span>
                        <AdminForm
                          action={removeRelationAction.bind(null, p.id, l.productId, kind)}
                          submitLabel={t.admin.remove}
                          variant="secondary"
                          className="shrink-0"
                        >
                          {null}
                        </AdminForm>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
        <AdminForm
          action={addRelationAction.bind(null, p.id)}
          submitLabel={r.add}
          resetOnSuccess
          className="grid items-end gap-3 rounded-2xl border-2 border-dashed border-brand-300/70 bg-brand-50/40 p-3.5 sm:grid-cols-2 lg:grid-cols-[2fr_1.2fr_auto_auto]"
        >
          <Select name="relatedProductId" label={r.product} options={relations.options} />
          <Select
            name="kind"
            label={r.kind}
            options={[
              { value: 'cross_sell', label: r.crossSell },
              { value: 'related', label: r.related },
            ]}
          />
          <Check name="twoWay" label={r.twoWay} />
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
