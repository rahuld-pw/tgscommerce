import Link from 'next/link';
import type { Route } from 'next';
import { inventorySummary } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { t } from '@/lib/i18n';
import { pageStore } from '@/server/admin-page';

export default async function StoreOverview() {
  const { ctx } = await pageStore();
  const rows = await inventorySummary(ctx);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{t.store.chooseLocation}</h1>
      {!rows.length && <p className="text-sm text-ink-500">{t.store.noLocations}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <Link key={r.locationId} href={`/store/${r.locationId}` as Route} className="block">
            <Card data-testid="store-card" className="h-full hover:border-brand-500">
              <CardTitle>
                {r.code} · {r.name}
              </CardTitle>
              <p className="mt-1 text-sm text-ink-700">
                {r.skus} {t.inventory.skus} · {r.units} {t.inventory.units.toLowerCase()}
                {r.inTransitIn ? ` · ${r.inTransitIn} ${t.inventory.inTransit.toLowerCase()}` : ''}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {r.lowStock > 0 && (
                  <Badge tone="warning">
                    {t.inventory.lowStock}: {r.lowStock}
                  </Badge>
                )}
                {r.pendingTransfers > 0 && (
                  <Badge tone="info">
                    {t.inventory.openTransfers}: {r.pendingTransfers}
                  </Badge>
                )}
                {r.openCounts > 0 && (
                  <Badge>
                    {t.inventory.openCounts}: {r.openCounts}
                  </Badge>
                )}
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
