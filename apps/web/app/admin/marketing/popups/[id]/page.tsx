import { adminPopup, marketingOptions } from '@gk/core';
import { Card } from '@gk/ui';
import { deleteMarketingAction, savePopupAction } from '@/app/admin/marketing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { PopupFields } from '@/components/marketing/admin-fields';
import { t } from '@/lib/i18n';
import { orNotFound, pageAdmin } from '@/server/admin-page';
import { storage } from '@/server/services';

export default async function EditPopupPage({ params }: PageProps<'/admin/marketing/popups/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const [popup, o] = await Promise.all([orNotFound(adminPopup(ctx, id)), marketingOptions(ctx)]);
  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <h1 className="mb-4 text-2xl font-semibold">{t.marketing.editPopup}</h1>
        <AdminForm action={savePopupAction} encType="multipart/form-data">
          <PopupFields
            v={popup}
            imageUrl={popup.imageKey ? storage().publicUrl(popup.imageKey) : null}
            products={o.products}
          />
        </AdminForm>
      </Card>
      <AdminForm action={deleteMarketingAction} submitLabel={t.marketing.delete} variant="danger">
        <input type="hidden" name="kind" value="popup" />
        <input type="hidden" name="id" value={popup.id} />
      </AdminForm>
    </div>
  );
}
