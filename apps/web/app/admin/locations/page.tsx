import Link from 'next/link';
import type { Route } from 'next';
import { adminLocations, can } from '@gk/core';
import { Badge } from '@gk/ui';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function LocationsPage() {
  const { ctx, user } = await pageAdmin();
  const locations = await adminLocations(ctx);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.admin.locations}</h1>
      {!can(user, 'locations.write') && (
        <p className="text-sm text-ink-500">
          Read only: locations and service areas are managed by super admins.
        </p>
      )}
      <table className="w-full text-sm">
        <thead className="text-left text-ink-500">
          <tr>
            <th className="py-1">Code</th>
            <th>{t.admin.name}</th>
            <th>Type</th>
            <th>City</th>
            <th>Pickup</th>
            <th>Own delivery</th>
            <th>{t.admin.active}</th>
          </tr>
        </thead>
        <tbody>
          {locations.map((l) => (
            <tr key={l.id} className="border-t border-ink-100">
              <td className="py-1">
                <Link
                  href={`/admin/locations/${l.id}` as Route}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {l.code}
                </Link>
              </td>
              <td>{l.name}</td>
              <td>
                <Badge>
                  {l.type === 'central_warehouse' ? 'Central warehouse' : 'School store'}
                </Badge>
              </td>
              <td>{l.city}</td>
              <td>{l.pickupEnabled ? '✓' : '—'}</td>
              <td>
                {l.localDeliveryEnabled
                  ? `✓${l.localDeliveryRadiusKm ? ` (${Number(l.localDeliveryRadiusKm)} km)` : ''}`
                  : '—'}
              </td>
              <td>{l.active ? '✓' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
