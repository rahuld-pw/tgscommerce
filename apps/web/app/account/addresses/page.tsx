import type { Metadata } from 'next';
import { listAddresses, type Address } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  defaultAddressAction,
  removeAddressAction,
  saveMyAddressAction,
} from '@/app/actions/addresses';
import { InlineForm } from '@/components/account/inline-form';
import { AddressPinField } from '@/components/address/pin-field';
import { EmptyState, PageHead } from '@/components/account/page-head';
import { PinIcon, PlusIcon } from '@/components/icons';
import { t } from '@/lib/i18n';
import { INDIAN_STATES } from '@/lib/states';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';

const A = t.addresses;
const C = t.checkout;
const input =
  'h-11 w-full rounded-2xl border border-ink-300 bg-white px-3 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none';

export const metadata: Metadata = { title: A.title, robots: { index: false } };

type Defaults = { name?: string | null; phone?: string | null };

function AddressFields({ a, defaults }: { a?: Address; defaults: Defaults }) {
  const field = (
    name: keyof Address & string,
    label: string,
    props: Record<string, unknown> = {},
  ) => (
    <label className="text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      <input
        name={name}
        defaultValue={(a?.[name] as string | null | undefined) ?? ''}
        className={input}
        {...props}
      />
    </label>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {a && <input type="hidden" name="addressId" value={a.id} />}
      {field('label', A.label, { placeholder: A.labelHint, maxLength: 40 })}
      {field('name', C.name, {
        required: true,
        autoComplete: 'name',
        defaultValue: a?.name ?? defaults.name ?? '',
      })}
      {field('phone', C.phone, {
        required: true,
        autoComplete: 'tel',
        inputMode: 'tel',
        defaultValue: a?.phone ?? defaults.phone ?? '',
      })}
      {field('line1', C.line1, { required: true, autoComplete: 'address-line1' })}
      {field('line2', C.line2, { autoComplete: 'address-line2' })}
      {field('landmark', C.landmark)}
      {field('city', C.city, { required: true, autoComplete: 'address-level2' })}
      <label className="text-sm">
        <span className="mb-1 block font-medium">{C.state}</span>
        <select name="state" defaultValue={a?.state ?? 'Karnataka'} className={input}>
          {INDIAN_STATES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {field('pincode', C.pincode, {
        required: true,
        inputMode: 'numeric',
        pattern: '[1-9][0-9]{5}',
        autoComplete: 'postal-code',
      })}
      <AddressPinField lat={a?.lat} lng={a?.lng} />
      {!a?.isDefault && (
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" name="isDefault" className="size-4" />
          {A.useAsDefault}
        </label>
      )}
    </div>
  );
}

/** The customer's address book: add, change, make default, remove. */
export default async function AddressesPage() {
  const user = await requireUser('/account/addresses');
  const list = await listAddresses(db(), user.userId);
  const defaults = { name: user.fullName, phone: user.phone };
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="min-w-0 space-y-3">
        <PageHead title={A.title} intro={A.intro} />
        {list.length === 0 && <EmptyState icon={PinIcon} text={A.empty} />}
        {list.map((a) => (
          <Card key={a.id} className="space-y-3 rounded-3xl" data-testid="address-card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="text-sm">
                <p className="flex items-center gap-2 font-semibold text-ink-900">
                  {a.label || a.name}
                  {a.isDefault && <Badge tone="success">{A.default}</Badge>}
                </p>
                {a.label && <p>{a.name}</p>}
                <p className="text-ink-700">
                  {[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}
                </p>
                <p className="text-ink-700">
                  {a.city}, {a.state} {a.pincode}
                </p>
                <p className="text-ink-500">{a.phone}</p>
                {a.lat != null && a.lng != null && (
                  <p
                    className="mt-1 flex items-center gap-1 text-xs font-medium text-success"
                    data-testid="address-pinned"
                  >
                    <PinIcon className="size-3.5" />
                    {A.pin.pinned}
                  </p>
                )}
              </div>
              {!a.isDefault && (
                <InlineForm
                  action={defaultAddressAction.bind(null, a.id)}
                  submitLabel={A.makeDefault}
                  variant="secondary"
                />
              )}
            </div>
            <details>
              <summary className="cursor-pointer text-sm text-brand-700">{A.edit}</summary>
              <div className="mt-3 space-y-3">
                <InlineForm action={saveMyAddressAction} submitLabel={A.save}>
                  <AddressFields a={a} defaults={defaults} />
                </InlineForm>
                <InlineForm
                  action={removeAddressAction.bind(null, a.id)}
                  submitLabel={A.remove}
                  variant="danger"
                />
              </div>
            </details>
          </Card>
        ))}
      </section>
      <Card className="h-fit rounded-3xl xl:sticky xl:top-24">
        <CardTitle className="mb-3 flex items-center gap-2">
          <PlusIcon className="size-5 text-brand-600" />
          {A.add}
        </CardTitle>
        <InlineForm action={saveMyAddressAction} submitLabel={A.save} testId="add-address">
          <AddressFields defaults={defaults} />
        </InlineForm>
      </Card>
    </div>
  );
}
