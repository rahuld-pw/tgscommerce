import { adminHeroSlide, marketingOptions } from '@gk/core';
import { Card } from '@gk/ui';
import { deleteMarketingAction, saveSlideAction } from '@/app/admin/marketing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { SlideFields } from '@/components/marketing/admin-fields';
import { t } from '@/lib/i18n';
import { orNotFound, pageAdmin } from '@/server/admin-page';
import { storage } from '@/server/services';

export default async function EditSlidePage({ params }: PageProps<'/admin/marketing/slides/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const [slide, o] = await Promise.all([
    orNotFound(adminHeroSlide(ctx, id)),
    marketingOptions(ctx),
  ]);
  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <h1 className="mb-4 text-2xl font-semibold">{t.marketing.editSlide}</h1>
        <AdminForm action={saveSlideAction} encType="multipart/form-data">
          <SlideFields
            v={slide}
            imageUrl={slide.imageKey ? storage().publicUrl(slide.imageKey) : null}
            products={o.products}
            campaigns={o.campaigns}
          />
        </AdminForm>
      </Card>
      <AdminForm action={deleteMarketingAction} submitLabel={t.marketing.delete} variant="danger">
        <input type="hidden" name="kind" value="slide" />
        <input type="hidden" name="id" value={slide.id} />
      </AdminForm>
    </div>
  );
}
