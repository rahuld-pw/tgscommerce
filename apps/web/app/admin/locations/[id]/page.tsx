import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminLocation, can, DomainError } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import {
  addServiceArea,
  generateRadius,
  removeServiceArea,
  clearRadiusAction,
  saveLocation,
} from '@/app/admin/actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export default async function LocationPage({
  params,
  searchParams,
}: PageProps<'/admin/locations/[id]'>) {
  const { id } = await params;
  const created = (await searchParams).created === '1';
  const { ctx, user } = await pageAdmin();
  const { location: l, areas } = await adminLocation(ctx, id).catch((e: unknown) => {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  });
  const editable = can(user, 'locations.write');
  const target = (a: (typeof areas)[number]) =>
    a.pincode
      ? `Pincode ${a.pincode}`
      : a.city
        ? `City: ${a.city}`
        : a.state
          ? `State: ${a.state}`
          : 'All India';
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">
        {l.code} · {l.name}
      </h1>
      {created && (
        <p
          role="status"
          className="rounded-xl bg-green-50 px-4 py-3 text-sm font-medium text-success ring-1 ring-green-600/20"
        >
          {t.admin.locationList.created}
        </p>
      )}
      {!editable && (
        <p className="text-sm text-ink-500">
          Read only: locations and service areas are managed by super admins.
        </p>
      )}

      <Card>
        <CardTitle className="mb-3">Settings</CardTitle>
        <fieldset disabled={!editable}>
          <AdminForm action={saveLocation.bind(null, l.id)}>
            <Grid>
              <Field name="name" label={t.admin.name} defaultValue={l.name} />
              <Field name="phone" label="Phone" defaultValue={l.phone} />
              <Field name="addressLine" label="Address" defaultValue={l.addressLine} />
              <Field name="legalName" label="Legal name (invoices)" defaultValue={l.legalName} />
              <Field name="gstin" label="GSTIN" defaultValue={l.gstin} />
              <Field
                name="packSlaHours"
                label="Pack SLA (hours)"
                type="number"
                defaultValue={l.packSlaHours}
              />
              <Field name="lat" label="Latitude" defaultValue={l.lat} inputMode="decimal" />
              <Field name="lng" label="Longitude" defaultValue={l.lng} inputMode="decimal" />
              <Field
                name="courierPickupRef"
                label={t.admin.courierPickupRef}
                hint={t.admin.courierPickupRefHint}
                defaultValue={l.courierPickupRef}
              />
            </Grid>
            <div className="flex flex-wrap gap-6">
              <Check name="active" label={t.admin.active} defaultChecked={l.active} />
              {l.type === 'school_store' && (
                <Check name="pickupEnabled" label="Store pickup" defaultChecked={l.pickupEnabled} />
              )}
              <Check
                name="localDeliveryEnabled"
                label="Own (local) delivery"
                defaultChecked={l.localDeliveryEnabled}
              />
            </div>
            {l.type === 'school_store' && (
              <fieldset>
                <legend className="mb-2 text-sm font-medium">
                  Pickup hours (IST) — e.g. 09:00-13:00, 14:00-18:00; empty = closed
                </legend>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {DAYS.map((d) => (
                    <Field
                      key={d}
                      name={`hours_${d}`}
                      label={d.toUpperCase()}
                      defaultValue={(l.pickupHours[d] ?? [])
                        .map(([a, b]) => `${a}-${b}`)
                        .join(', ')}
                    />
                  ))}
                </div>
              </fieldset>
            )}
          </AdminForm>
        </fieldset>
      </Card>

      <Card>
        <CardTitle className="mb-3">{t.admin.serviceAreas}</CardTitle>
        <table className="mb-4 w-full text-sm">
          <thead className="text-left text-ink-500">
            <tr>
              <th className="py-1">Mode</th>
              <th>Covers</th>
              <th>ETA (days)</th>
              <th>Source</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {areas.map((a) => (
              <tr key={a.id} className="border-t border-ink-100">
                <td className="py-1">{a.mode.replace('_', ' ')}</td>
                <td>{target(a)}</td>
                <td>
                  {a.etaMinDays}–{a.etaMaxDays}
                </td>
                <td>
                  <Badge tone={a.source === 'radius' ? 'info' : 'neutral'}>{a.source}</Badge>
                  {!a.active && <Badge className="ml-1">inactive</Badge>}
                </td>
                <td>
                  {editable && (
                    <AdminForm
                      action={removeServiceArea.bind(null, a.id)}
                      submitLabel={t.admin.remove}
                      variant="secondary"
                      className="flex gap-2"
                    >
                      {null}
                    </AdminForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {editable && (
          <div className="grid gap-6 lg:grid-cols-2">
            <AdminForm
              action={addServiceArea.bind(null, l.id)}
              submitLabel={t.admin.addServiceArea}
              resetOnSuccess
            >
              <Grid>
                <Select
                  name="mode"
                  label="Mode"
                  options={[
                    ...(l.type === 'school_store' ? [{ value: 'pickup', label: 'Pickup' }] : []),
                    { value: 'own_delivery', label: 'Own delivery' },
                    { value: 'courier', label: 'Courier' },
                  ]}
                />
                <Select
                  name="targetKind"
                  label="Covers"
                  options={[
                    { value: 'pincode', label: 'Pincode' },
                    { value: 'city', label: 'City' },
                    { value: 'state', label: 'State' },
                    { value: 'all_india', label: 'All India' },
                  ]}
                />
                <Field name="targetValue" label="Pincode / city / state" />
                <div className="grid grid-cols-2 gap-2">
                  <Field name="etaMinDays" label="ETA min" type="number" defaultValue={1} />
                  <Field name="etaMaxDays" label="ETA max" type="number" defaultValue={3} />
                </div>
              </Grid>
            </AdminForm>
            <AdminForm action={generateRadius.bind(null, l.id)} submitLabel={t.admin.generate}>
              <p className="text-sm text-ink-700">
                {t.admin.radius}: creates one own-delivery row per pincode within the radius (needs
                coordinates). Manual pincode rows win.
              </p>
              <p className="text-sm text-ink-700">
                {t.admin.radiusPincodes}{' '}
                <Link href="/admin/pincodes" className="font-medium text-brand-700 underline">
                  {t.pincodes.title}
                </Link>
              </p>
              {areas.some((a) => a.source === 'radius') && (
                <p className="text-sm text-ink-700">{t.admin.radiusClearHint}</p>
              )}
              <Grid>
                <Field
                  name="radiusKm"
                  label="Radius (km)"
                  defaultValue={l.localDeliveryRadiusKm ? Number(l.localDeliveryRadiusKm) : 5}
                  inputMode="decimal"
                />
                <div className="grid grid-cols-2 gap-2">
                  <Field name="etaMinDays" label="ETA min" type="number" defaultValue={1} />
                  <Field name="etaMaxDays" label="ETA max" type="number" defaultValue={2} />
                </div>
              </Grid>
            </AdminForm>
            {areas.some((a) => a.source === 'radius') && (
              <AdminForm
                action={clearRadiusAction.bind(null, l.id)}
                submitLabel={t.admin.radiusClear}
                variant="secondary"
              >
                {null}
              </AdminForm>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
