import Link from 'next/link';
import type { Route } from 'next';
import { listCategoryTree, listProducts, listSchools } from '@gk/core';
import { Card, CardTitle } from '@gk/ui';
import { ProductCard } from '@/components/catalog/product-card';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const loc = await currentLocation();
  const [categories, schools, kits] = await Promise.all([
    listCategoryTree(db()),
    listSchools(db()),
    listProducts(db(), { type: 'kit', pageSize: 8 }, { pincode: loc?.pincode ?? null }),
  ]);
  const s = storage();
  return (
    <div className="space-y-10">
      <section className="rounded-lg bg-brand-50 p-8">
        <h1 className="text-3xl font-bold text-ink-900">{t.app.name}</h1>
        <p className="mt-2 text-ink-700">{t.app.tagline}</p>
        {!loc && (
          <p className="mt-4 text-sm font-medium text-brand-700">{t.location.noLocationBanner}</p>
        )}
      </section>

      <section aria-labelledby="cats">
        <h2 id="cats" className="mb-4 text-xl font-semibold">
          {t.catalog.shopByCategory}
        </h2>
        <ul className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {categories.map((c) => (
            <li key={c.id}>
              <Link href={`/c/${c.slug}` as Route} className="block h-full">
                <Card className="h-full p-4 hover:border-brand-600">
                  <CardTitle className="text-base">{c.name}</CardTitle>
                  {c.children.length > 0 && (
                    <p className="mt-1 text-xs text-ink-500">
                      {c.children.map((ch) => ch.name).join(' · ')}
                    </p>
                  )}
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="schools">
        <h2 id="schools" className="mb-4 text-xl font-semibold">
          {t.catalog.shopBySchool}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
          {schools.map((sc) => (
            <li key={sc.id}>
              <Link
                href={`/schools/${sc.slug}` as Route}
                className="block rounded-lg border border-ink-300 bg-white p-4 hover:border-brand-600"
              >
                <p className="font-medium">{sc.name}</p>
                <p className="text-sm text-ink-500">
                  {sc.city}
                  {sc.board ? ` · ${sc.board}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {kits.items.length > 0 && (
        <section aria-labelledby="kits">
          <h2 id="kits" className="mb-4 text-xl font-semibold">
            {t.catalog.schoolKits}
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {kits.items.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
