import { notFound } from 'next/navigation';
import {
  DomainError,
  getMessageCampaign,
  linkedChannels,
  messageAudienceCount,
  messageCampaignOptions,
} from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  cancelCampaignAction,
  scheduleCampaignAction,
  testCampaignAction,
} from '@/app/admin/campaign-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { CampaignForm } from '@/components/admin/campaign-form';
import { Field } from '@/components/admin/fields';
import { dateTime } from '@/lib/inventory-format';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { classesReady } from '@/server/classes';
import { notifier } from '@/server/services';

const C = t.campaigns;

export default async function CampaignPage({ params }: PageProps<'/admin/campaigns/[id]'>) {
  const { ctx } = await pageAdmin();
  await classesReady();
  const { id } = await params;
  const c = await getMessageCampaign(ctx, id).catch((e) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  const [opts, n, audience] = await Promise.all([
    messageCampaignOptions(ctx),
    notifier(),
    messageAudienceCount(ctx, c.segment),
  ]);
  const editable = c.status === 'draft' || c.status === 'scheduled';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{c.name}</h1>
        <Badge>{C.status[c.status]}</Badge>
        {c.scheduledAt && c.status === 'scheduled' ? (
          <span className="text-sm text-ink-500">{dateTime(c.scheduledAt)}</span>
        ) : null}
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <Card>
          {editable ? (
            <CampaignForm
              campaign={c}
              schools={opts.schools}
              cities={opts.cities}
              linked={linkedChannels(n)}
            />
          ) : (
            <div className="space-y-2 text-sm">
              <p className="text-ink-500">{C.readOnly}</p>
              <p className="font-semibold">{c.title}</p>
              <p className="whitespace-pre-line">{c.message}</p>
              <p className="text-ink-500">{c.path}</p>
            </div>
          )}
        </Card>
        <div className="space-y-4">
          <Card data-testid="campaign-audience">
            <CardTitle>{editable ? C.audience : C.recipients}</CardTitle>
            <p className="mt-2 text-3xl font-bold tabular-nums">
              {editable ? audience : c.recipients}
            </p>
            {editable ? <p className="mt-1 text-xs text-ink-500">{C.audienceHint}</p> : null}
          </Card>
          {editable ? (
            <>
              <Card>
                <AdminForm action={testCampaignAction} submitLabel={C.test} variant="secondary">
                  <input type="hidden" name="id" value={c.id} />
                </AdminForm>
              </Card>
              <Card>
                <AdminForm action={scheduleCampaignAction} submitLabel={C.schedule}>
                  <input type="hidden" name="id" value={c.id} />
                  <Field name="at" label={C.scheduleAt} type="datetime-local" />
                </AdminForm>
              </Card>
              <Card>
                <AdminForm action={cancelCampaignAction} submitLabel={C.cancel} variant="danger">
                  <input type="hidden" name="id" value={c.id} />
                </AdminForm>
              </Card>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
