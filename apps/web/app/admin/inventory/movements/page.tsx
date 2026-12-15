import Link from 'next/link';
import type { Route } from 'next';
import { listMovements, transferPartners } from '@gk/core';
import { MovementFilters, readMovementType } from '@/components/inventory/movement-filters';
import { MovementsTable } from '@/components/inventory/movements-table';
import { t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';

export default async function AdminMovementsPage({
  searchParams,
}: PageProps<'/admin/inventory/movements'>) {
  const sp = await searchParams;
  const type = readMovementType(sp.type);
  const before = Number(sp.before) || undefined;
  const { ctx } = await pageAdmin();
  const locations = await transferPartners(ctx.db);
  const locationId =
    typeof sp.location === 'string' && locations.some((l) => l.id === sp.location)
      ? sp.location
      : undefined;
  const data = await listMovements(ctx, { locationId, type, beforeId: before });
  const qs = (b?: number) => {
    const u = new URLSearchParams();
    if (locationId) u.set('location', locationId);
    if (type) u.set('type', type);
    if (b) u.set('before', String(b));
    const s = u.toString();
    return `/admin/inventory/movements${s ? `?${s}` : ''}` as Route;
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.inventory.movements}</h1>
      <MovementFilters type={type} locations={locations} locationId={locationId} />
      <MovementsTable rows={data.rows} showLocation />
      <nav className="flex gap-4 text-sm">
        {before && <Link href={qs()}>{t.inventory.newest}</Link>}
        {data.nextBeforeId && <Link href={qs(data.nextBeforeId)}>{t.inventory.older} →</Link>}
      </nav>
    </div>
  );
}
