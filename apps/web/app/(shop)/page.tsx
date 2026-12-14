import { asc, eq, isNull, schema, withAnonContext } from '@gk/db';
import { Card, CardTitle } from '@gk/ui';
import { db } from '@/server/db';
import { t } from '@/lib/i18n';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  // Public catalogue reads run as the anon role, so RLS applies (only active rows).
  const categories = await withAnonContext(db(), (tx) =>
    tx
      .select({
        id: schema.categories.id,
        name: schema.categories.name,
        slug: schema.categories.slug,
      })
      .from(schema.categories)
      .where(isNull(schema.categories.parentId))
      .orderBy(asc(schema.categories.sort)),
  );
  const kitCount = await withAnonContext(
    db(),
    async (tx) =>
      (
        await tx
          .select({ id: schema.products.id })
          .from(schema.products)
          .where(eq(schema.products.type, 'kit'))
      ).length,
  );

  return (
    <div className="space-y-8">
      <section className="rounded-lg bg-brand-50 p-8">
        <h1 className="text-3xl font-bold text-ink-900">{t.app.name}</h1>
        <p className="mt-2 text-ink-700">{t.app.tagline}</p>
      </section>
      <section aria-labelledby="cats">
        <h2 id="cats" className="mb-4 text-xl font-semibold">
          Shop by category
        </h2>
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {categories.map((c) => (
            <li key={c.id}>
              <Card className="p-4">
                <CardTitle className="text-base">{c.name}</CardTitle>
              </Card>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-500">
          {kitCount} school kits available. Listing, search and product pages arrive in Phase 2.
        </p>
      </section>
    </div>
  );
}
