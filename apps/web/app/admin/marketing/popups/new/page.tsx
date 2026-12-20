import { marketingOptions } from '@gk/core';
import { Card } from '@gk/ui';
import { savePopupAction } from '@/app/admin/marketing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { PopupFields } from '@/components/marketing/admin-fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function NewPopupPage() {
  const { ctx } = await pageAdmin();
  const o = await marketingOptions(ctx);
  return (
    <Card className="max-w-3xl">
      <h1 className="mb-4 text-2xl font-semibold">{t.marketing.newPopup}</h1>
      <AdminForm action={savePopupAction} submitLabel="Create" encType="multipart/form-data">
        <PopupFields imageUrl={null} products={o.products} />
      </AdminForm>
    </Card>
  );
}
