import type { Metadata } from 'next';
import { listProducts } from '@gk/core';
import { Listing } from '@/components/catalog/listing';
import { format, t } from '@/lib/i18n';
import { listingQuery, toListFilters } from '@/lib/search-params';
import { db } from '@/server/db';
import { scopeFacets, scopedSchools, menuCategories } from '@/server/categories';
import { currentLocation, shopMode } from '@/server/location';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Search', robots: { index: false } };

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const loc = await currentLocation();
  const query = listingQuery(await searchParams, loc ? await shopMode() : undefined);
  const [result, menu, scope] = await Promise.all([
    listProducts(db(), toListFilters(query), { pincode: loc?.pincode ?? null }),
    menuCategories(),
    scopeFacets({ q: query.q, categorySlug: query.category }),
  ]);
  const schools = await scopedSchools(scope, query.school);
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
        {query.q ? format(t.catalog.resultsFor, { q: query.q }) : t.catalog.search}
      </h1>
      <Listing
        basePath="/search"
        query={query}
        result={result}
        pincode={loc?.pincode ?? null}
        categories={menu}
        facets={scope.terms}
        available={scope}
        schools={schools}
      />
    </div>
  );
}
