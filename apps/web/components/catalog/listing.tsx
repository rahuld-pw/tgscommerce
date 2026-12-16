import Link from 'next/link';
import type { Route } from 'next';
import type { ListResult } from '@gk/core';
import { Button, buttonVariants, Input, Label } from '@gk/ui';
import type { ProductListQuery } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { withParams } from '@/lib/search-params';
import { storage } from '@/server/services';
import { ProductCard } from './product-card';

type Query = Omit<ProductListQuery, 'pincode'>;

/** Product grid + GET filter form (works without JavaScript) + pagination. */
export function Listing({
  basePath,
  query,
  result,
  pincode,
}: {
  basePath: string;
  query: Query;
  result: ListResult;
  pincode: string | null;
}) {
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const keep = {
    q: query.q,
    sort: query.sort,
    mode: query.mode,
    type: query.type,
    grade: query.grade,
    minPrice: query.minPrice !== undefined ? query.minPrice / 100 : undefined,
    maxPrice: query.maxPrice !== undefined ? query.maxPrice / 100 : undefined,
  };
  const s = storage();
  const active = [query.sort, query.mode, query.type, query.minPrice, query.maxPrice].some(
    (v) => v !== undefined,
  );
  return (
    <div className="space-y-4">
      <details
        open={active}
        className="rounded-lg border border-ink-300 bg-white"
        data-testid="filters"
      >
        <summary className="cursor-pointer px-4 py-2 text-sm font-medium">
          {t.catalog.filters}
          {active ? ' •' : ''}
        </summary>
        <form
          method="get"
          action={basePath}
          className="grid gap-4 border-t border-ink-100 p-4 text-sm sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
          aria-label={t.catalog.filters}
        >
          {query.q && <input type="hidden" name="q" value={query.q} />}
          <fieldset className="space-y-1">
            <Label htmlFor="sort">{t.catalog.sort}</Label>
            <select
              id="sort"
              name="sort"
              defaultValue={query.sort ?? ''}
              className="h-10 w-full rounded-md border border-ink-300 bg-white px-2"
            >
              {query.q && <option value="relevance">{t.catalog.sortRelevance}</option>}
              <option value={query.q ? 'name' : ''}>{t.catalog.sortName}</option>
              <option value="price_asc">{t.catalog.sortPriceAsc}</option>
              <option value="price_desc">{t.catalog.sortPriceDesc}</option>
              <option value="newest">{t.catalog.sortNewest}</option>
            </select>
          </fieldset>
          <fieldset className="space-y-1">
            <Label htmlFor="mode">{t.catalog.fulfilment}</Label>
            <select
              id="mode"
              name="mode"
              defaultValue={query.mode ?? ''}
              className="h-10 w-full rounded-md border border-ink-300 bg-white px-2"
            >
              <option value="">{t.catalog.anyMode}</option>
              <option value="pickup">{t.catalog.pickupOnly}</option>
              <option value="delivery">{t.catalog.deliveryOnly}</option>
            </select>
          </fieldset>
          <fieldset className="space-y-1">
            <Label htmlFor="type">{t.catalog.type}</Label>
            <select
              id="type"
              name="type"
              defaultValue={query.type ?? ''}
              className="h-10 w-full rounded-md border border-ink-300 bg-white px-2"
            >
              <option value="">{t.catalog.anyType}</option>
              <option value="kit">{t.catalog.kitsOnly}</option>
              <option value="standard">{t.catalog.itemsOnly}</option>
            </select>
          </fieldset>
          <fieldset>
            <legend className="mb-1 font-medium">{t.catalog.priceRange}</legend>
            <div className="flex gap-2">
              <Input
                aria-label={t.catalog.min}
                placeholder={t.catalog.min}
                name="minPrice"
                inputMode="numeric"
                defaultValue={keep.minPrice}
              />
              <Input
                aria-label={t.catalog.max}
                placeholder={t.catalog.max}
                name="maxPrice"
                inputMode="numeric"
                defaultValue={keep.maxPrice}
              />
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              {t.catalog.applyFilters}
            </Button>
            <Link
              href={withParams(basePath, { q: query.q }) as Route}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              {t.catalog.clearFilters}
            </Link>
          </div>
        </form>
      </details>

      <section aria-live="polite">
        <h2 className="mb-3 text-sm font-normal text-ink-500" data-testid="result-count">
          {format(t.catalog.results, { n: result.total })}
        </h2>
        {result.items.length === 0 ? (
          <p className="rounded-md bg-ink-100 p-6 text-ink-700">
            {result.locationFiltered && pincode
              ? format(t.catalog.noResultsHere, { pincode })
              : t.catalog.noResults}
          </p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {result.items.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="mt-6 flex items-center justify-between text-sm">
            {result.page > 1 ? (
              <Link
                href={withParams(basePath, { ...keep, page: result.page - 1 }) as Route}
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                {t.catalog.previous}
              </Link>
            ) : (
              <span />
            )}
            <span>{format(t.catalog.page, { page: result.page, pages })}</span>
            {result.page < pages ? (
              <Link
                href={withParams(basePath, { ...keep, page: result.page + 1 }) as Route}
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                {t.catalog.next}
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
    </div>
  );
}
