import type { Metadata } from 'next';
import Link from 'next/link';
import { pickupStoresNear, viewCart } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { requestBulkAction } from '@/app/actions/bulk';
import { AdminForm } from '@/components/admin/admin-form';
import { Field, Grid, Select } from '@/components/admin/fields';
import { formatInr } from '@/lib/catalog-format';
import { t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { absoluteUrl } from '@/server/seo';

const B = t.bulk;

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: B.title,
    description: B.intro,
    alternates: { canonical: absoluteUrl('/bulk') },
  };
}

/** Schools and institutions ask for a quote for what is in their cart (D-180). */
export default async function BulkPage() {
  const [user, owner, loc] = await Promise.all([currentUser(), cartOwner(), currentLocation()]);
  const cart =
    user && owner
      ? await viewCart(db(), owner, { pincode: loc?.pincode ?? null, userId: user.userId })
      : null;
  const lines = cart?.lines.filter((l) => !l.isKit) ?? [];
  const skipped = (cart?.lines.length ?? 0) > lines.length;
  const stores = loc ? await pickupStoresNear(db(), loc.pincode).catch(() => []) : [];
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{B.title}</h1>
        <p className="mt-2 max-w-3xl text-ink-600">{B.intro}</p>
      </div>
      {!user ? (
        <Card>
          <p className="text-sm">{B.signIn}</p>
          <Link
            href={'/login?next=/bulk' as never}
            className="mt-3 inline-flex h-10 items-center rounded-full bg-brand-600 px-5 text-sm font-semibold text-white"
          >
            {t.nav.login}
          </Link>
        </Card>
      ) : !lines.length ? (
        <Card>
          <p className="text-sm">{B.cartEmpty}</p>
          <Link
            href={'/account/bulk' as never}
            className="mt-3 inline-block text-sm text-brand-700 hover:underline"
          >
            {B.mine}
          </Link>
        </Card>
      ) : (
        <Card>
          <AdminForm action={requestBulkAction} submitLabel={B.submit}>
            <CardTitle>{B.fromCart}</CardTitle>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="bulk-lines">
                <thead>
                  <tr className="text-left text-ink-500">
                    <th className="py-1">{B.item}</th>
                    <th className="text-right">{B.shelf}</th>
                    <th className="text-right">{B.qty}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-t border-ink-100">
                      <td className="py-2">
                        <span className="font-medium">{l.productName}</span>
                        <span className="block text-xs text-ink-500">
                          {l.title} · {l.skuCode}
                        </span>
                      </td>
                      <td className="text-right">
                        {l.unitPricePaise != null ? formatInr(l.unitPricePaise) : '—'}
                      </td>
                      <td className="text-right">
                        <input
                          type="number"
                          name={`qty:${l.skuId}`}
                          min={0}
                          max={10000}
                          defaultValue={l.quantity}
                          aria-label={`${B.qty} ${l.skuCode}`}
                          className="w-24 rounded-lg border border-ink-200 px-2 py-1 text-right"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {skipped && <p className="text-xs text-ink-500">{B.kitsNote}</p>}
            <Grid>
              <Field name="institutionName" label={B.institution} required />
              <Field name="gstin" label={B.gstin} hint={B.gstinHint} />
              <Field
                name="contactName"
                label={B.contactName}
                defaultValue={user.fullName}
                required
              />
              <Field name="phone" type="tel" label={B.phone} defaultValue={user.phone} required />
              <Field name="email" type="email" label={B.email} defaultValue={user.email} />
              <Field name="neededBy" type="date" label={B.neededBy} />
              <Select
                name="locationId"
                label={B.store}
                options={[
                  { value: '', label: B.anyStore },
                  ...stores.map((s) => ({ value: s.locationId, label: `${s.name}, ${s.city}` })),
                ]}
              />
            </Grid>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">{B.message}</span>
              <textarea
                name="message"
                maxLength={1000}
                rows={3}
                className="w-full rounded-xl border border-ink-300 px-3 py-2"
              />
            </label>
          </AdminForm>
        </Card>
      )}
    </div>
  );
}
