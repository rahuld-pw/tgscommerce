import { Card, CardTitle } from '@gk/ui';
import { deleteImage, uploadImage } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { storage, uploadsWillVanish } from '@/server/services';

type Image = { id: string; storageKey: string; alt: string };

/**
 * Upload, list and remove the images of a product or a kit (kits are products too, so they use
 * the same `product_images` rows). The first image is the card and search picture.
 */
export function ImageManager({
  productId,
  images,
  hint,
}: {
  productId: string;
  images: Image[];
  hint?: string;
}) {
  const s = storage();
  return (
    <Card data-testid="image-manager">
      <CardTitle className="mb-1">{t.admin.images}</CardTitle>
      {hint ? <p className="mb-3 text-sm text-ink-500">{hint}</p> : null}
      {images.length === 0 ? (
        <p className="mb-4 text-sm text-ink-500">{t.admin.imagesNone}</p>
      ) : (
        <ul className="mb-4 flex flex-wrap gap-3">
          {images.map((img) => (
            <li key={img.id} className="w-28 space-y-1 text-xs" data-testid="admin-image">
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
      )}
      {uploadsWillVanish() ? (
        <p
          data-testid="storage-warning"
          className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-danger ring-1 ring-red-600/20"
        >
          {t.admin.uploadsVanish}
        </p>
      ) : null}
      <AdminForm
        action={uploadImage.bind(null, productId)}
        submitLabel={t.admin.upload}
        encType="multipart/form-data"
        resetOnSuccess
      >
        <Grid>
          <div className="space-y-1">
            <label htmlFor="f-file" className="text-sm font-medium">
              {t.admin.imageFile}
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
          <Field name="alt" label={t.admin.imageAlt} hint={t.admin.imageAltHint} />
        </Grid>
      </AdminForm>
    </Card>
  );
}
