import type { Metadata } from 'next';
import { after } from 'next/server';
import { brandBySlug, listProducts, logSearch } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { Listing } from '@/components/catalog/listing';
import { format, t } from '@/lib/i18n';
import { listingQuery, toListFilters } from '@/lib/search-params';
import { db } from '@/server/db';
import { scopeFacets, scopedSchools, menuCategories } from '@/server/categories';
import { currentLocation, shopMode } from '@/server/location';
import { storage } from '@/server/services';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Search', robots: { index: false } };

export default async function SearchPage({ searchParams }: PageProps<'/search'>) {
  await classesReady();
  const loc = await currentLocation();
  const query = listingQuery(await searchParams, loc ? await shopMode() : undefined);
  const [result, menu, scope, brand] = await Promise.all([
    listProducts(db(), toListFilters(query), { pincode: loc?.pincode ?? null }),
    menuCategories(),
    scopeFacets({ q: query.q, categorySlug: query.category }),
    query.brand ? brandBySlug(db(), query.brand) : Promise.resolve(null),
  ]);
  const schools = await scopedSchools(scope, query.school);
  const note = result.searchNote;
  // Count the search (D-176): page 1 only, words only, after the response.
  if (query.q && (query.page ?? 1) === 1) after(() => logSearch(db(), query.q!, result.total));
  return (
    <div className="space-y-5">
      {brand ? (
        // A brand's products (D-177): logo, about and maker details.
        <header className="flex flex-wrap items-center gap-4" data-testid="brand-header">
          {brand.logoKey && (
            // eslint-disable-next-line @next/next/no-img-element -- brand logo of unknown shape
            <img
              src={storage().publicUrl(brand.logoKey)}
              alt={brand.name}
              className="h-16 w-auto max-w-40 rounded-xl bg-white object-contain p-2 ring-1 ring-ink-200"
            />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
              {format(t.brands.brandProducts, { brand: brand.name })}
            </h1>
            {brand.description && (
              <p className="max-w-3xl text-sm text-ink-600">{brand.description}</p>
            )}
            {brand.manufacturerName && (
              <p className="text-xs text-ink-500">
                {t.brands.madeBy}:{' '}
                {[brand.manufacturerName, brand.manufacturerAddress].filter(Boolean).join(', ')}
                {brand.countryOfOrigin ? ` · ${t.brands.origin}: ${brand.countryOfOrigin}` : ''}
              </p>
            )}
          </div>
        </header>
      ) : (
        <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
          {query.q ? format(t.catalog.resultsFor, { q: query.q }) : t.catalog.search}
        </h1>
      )}
      {note && (note.corrected || note.grade !== null || note.loose || result.total === 0) && (
        <div className="space-y-1 text-sm text-ink-700" data-testid="search-note">
          {note.corrected && <p>{format(t.searchWords.showingFor, { q: note.corrected })}</p>}
          {note.grade !== null && (
            <p>{format(t.searchWords.inClass, { grade: gradeLabel(note.grade) })}</p>
          )}
          {note.loose && <p>{t.searchWords.loose}</p>}
          {result.total === 0 && <p className="text-ink-500">{t.searchWords.nothingTips}</p>}
        </div>
      )}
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
