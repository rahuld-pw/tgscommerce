import { schema, sql, withUserContext } from '@gk/db';
import { Card, CardTitle } from '@gk/ui';
import { requirePanel } from '@/server/auth';
import { db } from '@/server/db';

export default async function AdminDashboard() {
  const user = await requirePanel('admin', '/admin');
  const counts = await withUserContext(db(), { userId: user.userId }, async (tx) => {
    const [row] = await tx
      .select({
        products: sql<number>`(select count(*)::int from ${schema.products})`,
        skus: sql<number>`(select count(*)::int from ${schema.skus})`,
        locations: sql<number>`(select count(*)::int from ${schema.locations})`,
        lowStock: sql<number>`(select count(*)::int from ${schema.inventoryLevels} where ${schema.inventoryLevels.onHand} - ${schema.inventoryLevels.reserved} <= ${schema.inventoryLevels.reorderLevel})`,
      })
      .from(sql`(select 1) as one`);
    return row!;
  });
  const tiles = [
    ['Products', counts.products],
    ['SKUs', counts.skus],
    ['Locations', counts.locations],
    ['Low-stock rows', counts.lowStock],
  ] as const;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {tiles.map(([label, value]) => (
          <li key={label}>
            <Card className="p-4">
              <p className="text-sm text-ink-500">{label}</p>
              <p className="text-2xl font-semibold">{value}</p>
            </Card>
          </li>
        ))}
      </ul>
      <Card>
        <CardTitle>Coming next</CardTitle>
        <p className="mt-2 text-sm text-ink-700">
          Catalogue, locations and service areas arrive in Phase 2; inventory in Phase 3.
        </p>
      </Card>
    </div>
  );
}
