import { marketingOptions } from '@gk/core';
import { Card } from '@gk/ui';
import { saveSlideAction } from '@/app/admin/marketing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { SlideFields } from '@/components/marketing/admin-fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function NewSlidePage() {
  const { ctx } = await pageAdmin();
  const o = await marketingOptions(ctx);
  return (
    <Card className="max-w-3xl">
      <h1 className="mb-4 text-2xl font-semibold">{t.marketing.newSlide}</h1>
      <AdminForm action={saveSlideAction} submitLabel="Create" encType="multipart/form-data">
        <SlideFields imageUrl={null} products={o.products} campaigns={o.campaigns} />
      </AdminForm>
    </Card>
  );
}
