import { couponSegments } from '@gk/core';
import { istDateTime } from '@gk/pricing';
import { Check, Field, Grid, rupees, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { ScopeField } from './campaign-form';

const a = () => t.pricing.admin;

export interface CouponFormValues {
  id: string;
  code: string;
  description: string | null;
  type: 'percent' | 'flat' | 'free_shipping';
  value: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  perUserLimit: number | null;
  firstOrderOnly: boolean;
  stackableWithOffers: boolean;
  allowedSchoolIds: string[] | null;
  allowedSegments: string[] | null;
  active: boolean;
  scopeText: string;
}

export function CouponForm({
  v,
  schools,
}: {
  v?: CouponFormValues;
  schools: { value: string; label: string }[];
}) {
  const value =
    v?.type === 'percent' ? String(v.value / 100) : v?.type === 'flat' ? rupees(v.value) : '';
  return (
    <>
      {v && <input type="hidden" name="id" value={v.id} />}
      <Grid>
        <Field name="code" label={a().code} defaultValue={v?.code} required />
        <Field name="description" label={a().description} defaultValue={v?.description} />
        <Select
          name="type"
          label={a().type}
          defaultValue={v?.type ?? 'flat'}
          options={[
            { value: 'flat', label: a().flat },
            { value: 'percent', label: a().percent },
            { value: 'free_shipping', label: a().freeShipping },
          ]}
        />
        <Field name="value" label={a().value} defaultValue={value} inputMode="decimal" />
        <Field
          name="maxDiscount"
          label={a().maxDiscount}
          defaultValue={rupees(v?.maxDiscountPaise)}
          inputMode="decimal"
        />
        <Field
          name="minOrder"
          label={a().minOrder}
          defaultValue={rupees(v?.minOrderPaise ?? 0)}
          inputMode="decimal"
        />
        <Field
          name="startsAt"
          label={a().start}
          type="datetime-local"
          defaultValue={istDateTime(v?.startsAt ?? new Date())}
          required
        />
        <Field
          name="endsAt"
          label={a().end}
          type="datetime-local"
          defaultValue={v?.endsAt ? istDateTime(v.endsAt) : ''}
        />
        <Field
          name="usageLimit"
          label={a().usageLimit}
          type="number"
          defaultValue={v?.usageLimit}
        />
        <Field
          name="perUserLimit"
          label={a().perUserLimit}
          type="number"
          defaultValue={v?.perUserLimit}
        />
      </Grid>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Check name="active" label={t.admin.active} defaultChecked={v?.active ?? true} />
        <Check
          name="firstOrderOnly"
          label={a().firstOrderOnly}
          defaultChecked={v?.firstOrderOnly ?? false}
        />
        <Check
          name="stackableWithOffers"
          label={a().stackableWithOffers}
          defaultChecked={v?.stackableWithOffers ?? true}
        />
      </div>
      <Grid>
        <Select
          name="schools"
          label={a().schools}
          multiple
          defaultValue={v?.allowedSchoolIds ?? []}
          options={schools}
        />
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium">{a().segments}</legend>
          {couponSegments.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="segments"
                value={s}
                defaultChecked={v?.allowedSegments?.includes(s) ?? false}
                className="h-4 w-4"
              />
              {a().segment[s]}
            </label>
          ))}
        </fieldset>
      </Grid>
      <ScopeField
        name="scopes"
        label={a().scope}
        defaultValue={v?.scopeText ?? ''}
        hint={a().couponScopeHint}
      />
    </>
  );
}
