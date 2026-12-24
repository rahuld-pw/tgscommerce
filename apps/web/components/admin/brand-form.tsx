import type { BrandDetail } from '@gk/core';
import { Label } from '@gk/ui';
import { t } from '@/lib/i18n';
import { Check, Field, Grid } from './fields';
import { SlugField } from './slug-field';

const B = t.brands;
const area =
  'w-full rounded-xl border border-ink-300/80 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none';

function Area({
  name,
  label,
  value,
  rows = 3,
}: {
  name: string;
  label: string;
  value?: string | null;
  rows?: number;
}) {
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor={`f-${name}`}>{label}</Label>
      <textarea
        id={`f-${name}`}
        name={name}
        rows={rows}
        defaultValue={value ?? ''}
        className={area}
      />
    </div>
  );
}

/** Brand fields (D-177): name, logo, description, maker details and, when editing, supplier. */
export function BrandForm({ b, logoUrl }: { b?: BrandDetail; logoUrl?: string | null }) {
  const s = b?.supplier;
  return (
    <div className="space-y-6">
      {b && <input type="hidden" name="id" value={b.id} />}
      <Grid>
        <Field name="name" label={B.name} defaultValue={b?.name} required />
        <SlugField defaultValue={b?.slug} />
        <Field
          name="website"
          label={B.website}
          defaultValue={b?.website}
          type="url"
          placeholder="https://"
        />
        <div className="space-y-2">
          <Label htmlFor="f-logo">{B.logo}</Label>
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded file
            <img
              src={logoUrl}
              alt=""
              data-testid="brand-logo-preview"
              className="h-16 w-auto rounded-lg bg-white object-contain p-1 ring-1 ring-ink-300/60"
            />
          )}
          <input
            id="f-logo"
            name="logo"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
          />
          <p className="text-xs text-ink-500">{B.logoHint}</p>
          {logoUrl && <Check name="removeLogo" label={B.removeLogo} />}
        </div>
        <Area name="description" label={B.description} value={b?.description} />
        {b && <Check name="active" label={B.active} defaultChecked={b.active} />}
      </Grid>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-ink-900">{B.maker}</legend>
        <p className="text-xs text-ink-500">{B.makerHint}</p>
        <Grid>
          <Field
            name="manufacturerName"
            label={B.manufacturerName}
            defaultValue={b?.manufacturerName}
          />
          <Field
            name="countryOfOrigin"
            label={B.countryOfOrigin}
            defaultValue={b?.countryOfOrigin}
            placeholder="India"
          />
          <Area
            name="manufacturerAddress"
            label={B.manufacturerAddress}
            value={b?.manufacturerAddress}
            rows={2}
          />
        </Grid>
      </fieldset>
      <fieldset className="space-y-3 rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-200">
        <legend className="px-1 text-sm font-semibold text-ink-900">{B.supplier}</legend>
        <input type="hidden" name="supplierShown" value="1" />
        <p className="text-xs text-ink-500">{B.supplierHint}</p>
        <Grid>
          <Field name="supplierName" label={B.supplierName} defaultValue={s?.supplierName} />
          <Field name="contactName" label={B.contactName} defaultValue={s?.contactName} />
          <Field name="phone" label={B.phone} defaultValue={s?.phone} type="tel" />
          <Field name="email" label={B.email} defaultValue={s?.email} type="email" />
          <Field name="gstin" label={B.gstin} defaultValue={s?.gstin} />
          <Field
            name="leadTimeDays"
            label={B.leadTimeDays}
            defaultValue={s?.leadTimeDays}
            type="number"
            inputMode="numeric"
          />
          <Area name="address" label={B.address} value={s?.address} rows={2} />
          <Area name="notes" label={B.notes} value={s?.notes} rows={2} />
        </Grid>
      </fieldset>
    </div>
  );
}
