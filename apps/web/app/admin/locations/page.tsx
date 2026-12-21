import Link from 'next/link';
import type { Route } from 'next';
import { adminLocations, can } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { createLocationAction } from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function LocationsPage() {
  const { ctx, user } = await pageAdmin();
  const locations = await adminLocations(ctx);
  const L = t.admin.locationList;
  const editable = can(user, 'locations.write');
  return (
    <div
      className={`grid gap-6 ${editable ? 'xl:grid-cols-[minmax(0,1fr)_24rem] xl:items-start' : ''}`}
    >
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1>{t.admin.locations}</h1>
          <span className="rounded-full bg-ink-100 px-2.5 py-0.5 text-sm font-semibold text-ink-700 tabular-nums">
            {locations.length}
          </span>
        </div>
        <p className="text-sm text-ink-500">{editable ? L.hint : L.readOnly}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="location-table">
            <thead>
              <tr>
                <th>{t.admin.name}</th>
                <th className="hidden md:table-cell">{L.type}</th>
                <th className="hidden sm:table-cell">{L.city}</th>
                <th className="hidden lg:table-cell">{L.pickup}</th>
                <th className="hidden lg:table-cell">{L.ownDelivery}</th>
                <th>{L.status}</th>
              </tr>
            </thead>
            <tbody>
              {locations.map((l) => (
                <tr key={l.id}>
                  <td>
                    <Link
                      href={`/admin/locations/${l.id}` as Route}
                      className="font-semibold text-ink-900 hover:text-brand-700"
                    >
                      {l.name}
                    </Link>
                    <span className="block text-xs text-ink-500">
                      {l.code}
                      <span className="sm:hidden"> · {l.city}</span>
                      <span className="md:hidden"> · {L.types[l.type]}</span>
                    </span>
                  </td>
                  <td className="hidden md:table-cell">
                    <Badge tone={l.type === 'central_warehouse' ? 'info' : 'brand'}>
                      {L.types[l.type]}
                    </Badge>
                  </td>
                  <td className="hidden sm:table-cell">
                    {l.city}
                    <span className="block text-xs text-ink-500">{l.pincode}</span>
                  </td>
                  <td className="hidden lg:table-cell">{l.pickupEnabled ? '✓' : '—'}</td>
                  <td className="hidden lg:table-cell">
                    {l.localDeliveryEnabled
                      ? `✓${l.localDeliveryRadiusKm ? ` (${format(L.km, { n: Number(l.localDeliveryRadiusKm) })})` : ''}`
                      : '—'}
                  </td>
                  <td>
                    <Badge tone={l.active ? 'success' : 'neutral'}>
                      {l.active ? t.admin.active : L.inactive}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editable && (
        <Card className="space-y-3 xl:sticky xl:top-24">
          <CardTitle>{L.addTitle}</CardTitle>
          <p className="text-xs text-ink-500">{L.addHint}</p>
          <AdminForm action={createLocationAction} submitLabel={L.create}>
            <Select
              name="type"
              label={L.type}
              defaultValue="school_store"
              options={[
                { value: 'school_store', label: L.types.school_store },
                { value: 'central_warehouse', label: L.types.central_warehouse },
              ]}
            />
            <Field name="name" label={t.admin.name} required />
            <Field name="code" label={L.codeLabel} hint={L.codeHint} />
            <Field name="addressLine" label={L.address} required />
            <Grid>
              <Field name="city" label={L.city} required />
              <Field name="state" label={L.state} required />
            </Grid>
            <Grid>
              <Field name="pincode" label={L.pincode} inputMode="numeric" required />
              <Field name="phone" label={L.phone} />
            </Grid>
            <Check name="pickupEnabled" label={L.pickupLabel} defaultChecked />
          </AdminForm>
        </Card>
      )}
    </div>
  );
}
