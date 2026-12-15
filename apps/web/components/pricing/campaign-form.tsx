import type { OfferTier } from '@gk/pricing';
import { istDateTime } from '@gk/pricing';
import { Check, Field, Grid, rupees } from '@/components/admin/fields';
import { t } from '@/lib/i18n';

const a = () => t.pricing.admin;

export interface CampaignFormValues {
  id: string;
  name: string;
  description: string | null;
  priority: number;
  stackableWithCoupons: boolean;
  combinable: boolean;
  active: boolean;
  tiers: OfferTier[];
  scopeText: string;
}

const EXTRA_ROWS = 3;

/** Campaign fields + tier builder (fixed rows; blank rows are ignored). Works without JS. */
export function CampaignForm({ v }: { v?: CampaignFormValues }) {
  const rows: (OfferTier | null)[] = [...(v?.tiers ?? []), ...Array(EXTRA_ROWS).fill(null)];
  return (
    <>
      {v && <input type="hidden" name="id" value={v.id} />}
      <Grid>
        <Field name="name" label={t.admin.name} defaultValue={v?.name} required />
        <Field name="priority" label={a().priority} type="number" defaultValue={v?.priority ?? 0} />
      </Grid>
      <Field name="description" label={a().description} defaultValue={v?.description} />
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Check name="active" label={t.admin.active} defaultChecked={v?.active ?? true} />
        <Check
          name="stackableWithCoupons"
          label={a().stackable}
          defaultChecked={v?.stackableWithCoupons ?? true}
        />
        <Check name="combinable" label={a().combinable} defaultChecked={v?.combinable ?? false} />
      </div>
      <fieldset className="min-w-0 space-y-2">
        <legend className="text-sm font-medium">{a().tiers}</legend>
        <p className="text-xs text-ink-500">{a().tierHint}</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm" data-testid="tier-table">
            <thead className="text-left text-ink-500">
              <tr>
                <th className="py-1">{a().start}</th>
                <th>{a().end}</th>
                <th>{a().type}</th>
                <th>{a().value}</th>
                <th>{a().cap}</th>
                <th>{a().label}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((tier, i) => (
                <tr key={i} className="align-top">
                  <td className="py-1 pr-2">
                    <input
                      type="datetime-local"
                      name={`tier.start.${i}`}
                      aria-label={`${a().start} ${i + 1}`}
                      defaultValue={tier ? istDateTime(tier.startsAt) : ''}
                      className="h-9 rounded-md border border-ink-300 px-2"
                    />
                  </td>
                  <td className="pr-2">
                    <input
                      type="datetime-local"
                      name={`tier.end.${i}`}
                      aria-label={`${a().end} ${i + 1}`}
                      defaultValue={tier?.endsAt ? istDateTime(tier.endsAt) : ''}
                      className="h-9 rounded-md border border-ink-300 px-2"
                    />
                  </td>
                  <td className="pr-2">
                    <select
                      name={`tier.type.${i}`}
                      aria-label={`${a().type} ${i + 1}`}
                      defaultValue={tier?.discountType ?? 'percent'}
                      className="h-9 rounded-md border border-ink-300 bg-white px-2"
                    >
                      <option value="percent">{a().percent}</option>
                      <option value="flat">{a().flat}</option>
                    </select>
                  </td>
                  <td className="pr-2">
                    <input
                      name={`tier.value.${i}`}
                      aria-label={`${a().value} ${i + 1}`}
                      inputMode="decimal"
                      defaultValue={
                        tier
                          ? tier.discountType === 'percent'
                            ? String(tier.value / 100)
                            : rupees(tier.value)
                          : ''
                      }
                      className="h-9 w-20 rounded-md border border-ink-300 px-2"
                    />
                  </td>
                  <td className="pr-2">
                    <input
                      name={`tier.cap.${i}`}
                      aria-label={`${a().cap} ${i + 1}`}
                      inputMode="decimal"
                      defaultValue={rupees(tier?.maxDiscountPaise)}
                      className="h-9 w-24 rounded-md border border-ink-300 px-2"
                    />
                  </td>
                  <td>
                    <input
                      name={`tier.label.${i}`}
                      aria-label={`${a().label} ${i + 1}`}
                      defaultValue={tier?.label ?? ''}
                      placeholder={a().labelPlaceholder}
                      maxLength={60}
                      className="h-9 w-full rounded-md border border-ink-300 px-2"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
      <ScopeField name="scopes" label={a().scope} defaultValue={v?.scopeText ?? 'all'} />
    </>
  );
}

export function ScopeField({
  name,
  label,
  defaultValue,
  hint,
}: {
  name: string;
  label: string;
  defaultValue: string;
  hint?: string;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={`f-${name}`} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={`f-${name}`}
        name={name}
        rows={4}
        defaultValue={defaultValue}
        className="w-full rounded-md border border-ink-300 p-2 font-mono text-sm"
        placeholder={'category: textbooks\nkit: KIT-BLR-NORTH-1'}
      />
      <p className="text-xs text-ink-500">{hint ?? a().scopeHint}</p>
    </div>
  );
}
