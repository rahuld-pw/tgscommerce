import { adminCampaign, campaignState, scopeText } from '@gk/core';
import { istDate } from '@gk/pricing';
import { Badge, Card } from '@gk/ui';
import { saveCampaignAction, toggleCampaignAction } from '@/app/admin/pricing-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { CampaignCalendar } from '@/components/pricing/campaign-calendar';
import { CampaignForm } from '@/components/pricing/campaign-form';
import { t } from '@/lib/i18n';
import { orNotFound, pageAdmin } from '@/server/admin-page';

export default async function CampaignPage({ params }: PageProps<'/admin/offers/[id]'>) {
  const { id } = await params;
  const { ctx } = await pageAdmin();
  const c = await orNotFound(adminCampaign(ctx, id));
  const now = new Date();
  const { state } = campaignState(c.active, c.tiers, now);
  const a = t.pricing.admin;
  const from = c.tiers[0] ? istDate(c.tiers[0].startsAt) : istDate(now);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{c.name}</h1>
        <Badge tone={state === 'live' ? 'success' : state === 'scheduled' ? 'info' : 'neutral'}>
          {a.state[state]}
        </Badge>
        <AdminForm
          action={toggleCampaignAction}
          submitLabel={c.active ? t.admin.deactivate : t.admin.activate}
          variant="secondary"
          className="flex items-center gap-2"
        >
          <input type="hidden" name="id" value={c.id} />
          <input type="hidden" name="active" value={String(!c.active)} />
        </AdminForm>
      </div>
      <Card>
        <h2 className="mb-3 text-lg font-semibold">{a.calendar}</h2>
        <CampaignCalendar tiers={c.tiers} fromIstDate={from} />
      </Card>
      <Card className="max-w-5xl">
        <AdminForm action={saveCampaignAction}>
          <CampaignForm
            v={{
              id: c.id,
              name: c.name,
              description: c.description,
              priority: c.priority,
              stackableWithCoupons: c.stackableWithCoupons,
              combinable: c.combinable,
              active: c.active,
              tiers: c.tiers,
              scopeText: scopeText(c.scopes),
            }}
          />
        </AdminForm>
      </Card>
    </div>
  );
}
