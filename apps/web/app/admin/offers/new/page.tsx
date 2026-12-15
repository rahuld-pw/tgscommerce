import { Card } from '@gk/ui';
import { saveCampaignAction } from '@/app/admin/pricing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { CampaignForm } from '@/components/pricing/campaign-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function NewCampaignPage() {
  await pageAdmin();
  return (
    <Card className="max-w-5xl">
      <h1 className="mb-4 text-2xl font-semibold">{t.pricing.admin.newCampaign}</h1>
      <AdminForm action={saveCampaignAction} submitLabel="Create">
        <CampaignForm />
      </AdminForm>
    </Card>
  );
}
