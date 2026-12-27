import type { MessageCampaign } from '@gk/core';
import { CAMPAIGN_CHANNELS } from '@gk/validators';
import { saveCampaignAction } from '@/app/admin/campaign-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Select } from '@/components/admin/fields';
import { gradeOptions } from '@/components/admin/product-fields';
import { t } from '@/lib/i18n';

const C = t.campaigns;

/** Campaign editor (D-189). Server component: call `classesReady()` first. */
export function CampaignForm({
  campaign,
  schools,
  cities,
  linked,
}: {
  campaign?: MessageCampaign;
  schools: { value: string; label: string }[];
  cities: string[];
  linked: readonly string[];
}) {
  const seg = campaign?.segment ?? {};
  const chosen = campaign?.channels ?? ['push', 'email'];
  return (
    <AdminForm action={saveCampaignAction} submitLabel={C.save}>
      {campaign ? <input type="hidden" name="id" value={campaign.id} /> : null}
      <Field name="name" label={C.name} defaultValue={campaign?.name} required />
      <Field name="title" label={C.msgTitle} defaultValue={campaign?.title} required />
      <div className="space-y-1.5">
        <label htmlFor="f-message" className="text-sm font-medium text-ink-900">
          {C.message}
        </label>
        <textarea
          id="f-message"
          name="message"
          rows={4}
          maxLength={500}
          required
          defaultValue={campaign?.message}
          className="w-full rounded-xl border border-ink-300 bg-white px-3.5 py-2.5 text-sm"
        />
        <p className="text-xs text-ink-500">{C.messageHint}</p>
      </div>
      <Field name="path" label={C.path} defaultValue={campaign?.path ?? '/'} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink-900">{C.channels}</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {CAMPAIGN_CHANNELS.map((c) => (
            <Check
              key={c}
              name="channels"
              value={c}
              label={linked.includes(c) ? C.channel[c] : `${C.channel[c]} (${C.notLinked})`}
              defaultChecked={chosen.includes(c)}
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="space-y-3 rounded-2xl border border-ink-300/60 p-4">
        <legend className="px-1 text-sm font-semibold text-ink-900">{C.group}</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <Select
            name="schoolId"
            label={C.school}
            defaultValue={seg.schoolId ?? ''}
            options={[{ value: '', label: C.anySchool }, ...schools]}
          />
          <Select
            name="grade"
            label={C.grade}
            defaultValue={seg.grade != null ? String(seg.grade) : ''}
            options={[{ value: '', label: C.anyGrade }, ...gradeOptions()]}
          />
          <Select
            name="city"
            label={C.city}
            defaultValue={seg.city ?? ''}
            options={[
              { value: '', label: C.anyCity },
              ...cities.map((c) => ({ value: c, label: c })),
            ]}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field
            name="orderedSince"
            label={C.orderedSince}
            type="date"
            defaultValue={seg.orderedSince ?? ''}
          />
          <Field
            name="notOrderedSince"
            label={C.notOrderedSince}
            type="date"
            defaultValue={seg.notOrderedSince ?? ''}
          />
          <Select
            name="hasChildren"
            label={C.hasChildren}
            defaultValue={seg.hasChildren == null ? '' : seg.hasChildren ? 'yes' : 'no'}
            options={[
              { value: '', label: C.any },
              { value: 'yes', label: C.yes },
              { value: 'no', label: C.no },
            ]}
          />
        </div>
        <p className="text-xs text-ink-500">{C.notOrderedHint}</p>
      </fieldset>
    </AdminForm>
  );
}
