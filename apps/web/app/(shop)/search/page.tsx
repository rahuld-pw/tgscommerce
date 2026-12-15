import type { Metadata } from 'next';
import { listProducts } from '@gk/core';
import { Listing } from '@/components/catalog/listing';
import { format, t } from '@/lib/i18n';
import { listingQuery, toListFilters } from '@/lib/search-params';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Search', robots: { index: false } };

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  const query = listingQuery(await searchParams);
  const loc = await currentLocation();
  const result = await listProducts(db(), toListFilters(query), { pincode: loc?.pincode ?? null });
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">
        {query.q ? format(t.catalog.resultsFor, { q: query.q }) : t.catalog.search}
      </h1>
      <Listing basePath="/search" query={query} result={result} pincode={loc?.pincode ?? null} />
    </div>
  );
}
