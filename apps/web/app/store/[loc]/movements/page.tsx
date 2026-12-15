import Link from 'next/link';
import type { Route } from 'next';
import { listMovements } from '@gk/core';
import { MovementFilters, readMovementType } from '@/components/inventory/movement-filters';
import { MovementsTable } from '@/components/inventory/movements-table';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StoreMovementsPage({
  params,
  searchParams,
}: PageProps<'/store/[loc]/movements'>) {
  const { loc } = await params;
  const sp = await searchParams;
  const type = readMovementType(sp.type);
  const before = Number(sp.before) || undefined;
  const { ctx } = await pageStore();
  const data = await listMovements(ctx, { locationId: loc, type, beforeId: before });
  const qs = (b?: number) => {
    const u = new URLSearchParams();
    if (type) u.set('type', type);
    if (b) u.set('before', String(b));
    const s = u.toString();
    return `/store/${loc}/movements${s ? `?${s}` : ''}` as Route;
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.inventory.movements}</h1>
      <MovementFilters type={type} />
      <MovementsTable rows={data.rows} />
      <nav className="flex gap-4 text-sm">
        {before && <Link href={qs()}>{t.inventory.newest}</Link>}
        {data.nextBeforeId && <Link href={qs(data.nextBeforeId)}>{t.inventory.older} →</Link>}
      </nav>
    </div>
  );
}
