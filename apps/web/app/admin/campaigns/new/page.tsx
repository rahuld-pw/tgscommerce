import { linkedChannels, messageCampaignOptions } from '@gk/core';
import { Card } from '@gk/ui';
import { CampaignForm } from '@/components/admin/campaign-form';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';
import { notifier } from '@/server/services';

export default async function NewCampaignPage() {
  const { ctx } = await pageAdmin();
  await classesReady();
  const [opts, n] = await Promise.all([messageCampaignOptions(ctx), notifier()]);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t.campaigns.new}</h1>
      <Card>
        <CampaignForm schools={opts.schools} cities={opts.cities} linked={linkedChannels(n)} />
      </Card>
    </div>
  );
}
