import { schema, sql, withUserContext } from '@gk/db';
import { Card, CardTitle } from '@gk/ui';
import { requirePanel } from '@/server/auth';
import { db } from '@/server/db';

export default async function StoreOverview() {
  const user = await requirePanel('store', '/store');
  // RLS limits inventory rows to the user's own store(s); admins see every location.
  const rows = await withUserContext(db(), { userId: user.userId }, (tx) =>
    tx
      .select({
        locationId: schema.inventoryLevels.locationId,
        name: schema.locations.name,
        skus: sql<number>`count(*)::int`,
        units: sql<number>`sum(${schema.inventoryLevels.onHand})::int`,
      })
      .from(schema.inventoryLevels)
      .innerJoin(
        schema.locations,
        sql`${schema.locations.id} = ${schema.inventoryLevels.locationId}`,
      )
      .groupBy(schema.inventoryLevels.locationId, schema.locations.name)
      .orderBy(schema.locations.name),
  );
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Store overview</h1>
      {rows.map((r) => (
        <Card key={r.locationId} data-testid="store-card">
          <CardTitle>{r.name}</CardTitle>
          <p className="mt-1 text-sm text-ink-700">
            {r.skus} SKUs in stock · {r.units} units on hand
          </p>
        </Card>
      ))}
      <p className="text-sm text-ink-500">
        Order queue, packing and pickup verification arrive in Phase 6.
      </p>
    </div>
  );
}
