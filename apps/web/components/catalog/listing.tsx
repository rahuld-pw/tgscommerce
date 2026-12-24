import Link from 'next/link';
import type { Route } from 'next';
import type { ListingFacets, ListResult, TermFacet } from '@gk/core';
import { Button, buttonVariants } from '@gk/ui';
import { CATALOG_TERM_KINDS, gradeLabel, type ProductListQuery } from '@gk/validators';
import { categoryLook } from '@/lib/category-look';
import { format, t } from '@/lib/i18n';
import { withParams } from '@/lib/search-params';
import type { FilterSchool, MenuCategory } from '@/server/categories';
import { storage } from '@/server/services';
import { ChevronRightIcon, CloseIcon } from '../icons';
import { AutoSubmitSelect, FilterPanel } from './filter-panel';
import { ProductCard } from './product-card';

type Query = Omit<ProductListQuery, 'pincode'>;

const GRADES = Array.from({ length: 15 }, (_, i) => i - 2);
/** Quick price bands in rupees: [min, max]. */
const BANDS: Array<[number | undefined, number | undefined]> = [
  [undefined, 100],
  [100, 500],
  [500, 1000],
  [1000, undefined],
];

const chip =
  'flex cursor-pointer items-center gap-2 rounded-xl border border-ink-300/80 bg-white px-3 py-2 text-sm text-ink-700 transition-colors hover:border-brand-300 has-[:checked]:border-brand-500 has-[:checked]:bg-brand-50 has-[:checked]:font-semibold has-[:checked]:text-brand-800 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-300';
const heading = 'mb-2.5 text-xs font-bold tracking-[0.1em] text-ink-500 uppercase';
const field =
  'h-10 w-full rounded-xl border border-ink-300/80 bg-white px-3 text-sm shadow-[inset_0_1px_2px_rgb(28_25_23/0.04)] focus:border-brand-500 focus:ring-4 focus:ring-brand-100 focus:outline-none';

/**
 * Product grid with a filter sidebar (a sheet behind a floating button on phones), sort,
 * removable filter chips and pagination. Filters are a plain GET form, so it works without JS.
 */
export function Listing({
  basePath,
  query,
  result,
  pincode,
  categories,
  currentCategory,
  facets = [],
  schools = [],
  available,
}: {
  basePath: string;
  query: Query;
  result: ListResult;
  pincode: string | null;
  /** Category tree for the sidebar; links go to /c/<slug> or, on search, ?category=. */
  categories: MenuCategory[];
  currentCategory?: string;
  /** Board, stream, subject, medium, publisher and section values in use (D-123). */
  facets?: TermFacet[];
  /** Active schools for the School filter (products and kits marked for a school). */
  schools?: FilterSchool[];
  /**
   * What the listing's products offer (D-143): classes, kits vs items, own brand. Filters
   * without a value here are hidden; a value already chosen in the URL always stays.
   */
  available?: Omit<ListingFacets, 'terms' | 'schoolSlugs'>;
}) {
  const grades = available
    ? GRADES.filter((g) => available.grades.includes(g) || g === query.grade)
    : GRADES;
  const showType = !available || (available.hasKits && available.hasItems) || !!query.type;
  const showOwn = !available || available.hasOwnBrand || query.own === '1';
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize));
  const rupees = (p: number | undefined) => (p !== undefined ? p / 100 : undefined);
  const keep = {
    q: query.q,
    category: query.category,
    sort: query.sort,
    mode: query.mode,
    type: query.type,
    own: query.own,
    school: query.school,
    grade: query.grade,
    board: query.board,
    stream: query.stream,
    subject: query.subject,
    medium: query.medium,
    publisher: query.publisher,
    section: query.section,
    minPrice: rupees(query.minPrice),
    maxPrice: rupees(query.maxPrice),
  };
  const onSearch = !basePath.startsWith('/c/');
  const categoryHref = (slug: string | undefined) =>
    (onSearch
      ? withParams(basePath, { ...keep, category: slug })
      : withParams(`/c/${slug}`, { ...keep, category: undefined })) as Route;
  const s = storage();

  const priceLabel = (min?: number, max?: number) =>
    min === undefined
      ? format(t.catalog.under, { n: max ?? 0 })
      : max === undefined
        ? format(t.catalog.over, { n: min })
        : format(t.catalog.between, { min, max });
  const findName = (slug?: string) =>
    categories.flatMap((c) => [c, ...c.children]).find((c) => c.slug === slug)?.name ?? slug;

  // Removable chips for every active filter (sort is not a filter).
  const active: { label: string; href: string }[] = [];
  if (onSearch && query.category)
    active.push({
      label: findName(query.category) ?? '',
      href: withParams(basePath, { ...keep, category: undefined }),
    });
  if (query.mode)
    active.push({
      label: query.mode === 'pickup' ? t.catalog.pickupOnly : t.catalog.deliveryOnly,
      href: withParams(basePath, { ...keep, mode: 'any' }),
    });
  if (query.type)
    active.push({
      label: query.type === 'kit' ? t.catalog.kitsOnly : t.catalog.itemsOnly,
      href: withParams(basePath, { ...keep, type: undefined }),
    });
  if (query.school)
    active.push({
      label: schools.find((x) => x.slug === query.school)?.name ?? query.school,
      href: withParams(basePath, { ...keep, school: undefined }),
    });
  if (query.grade !== undefined)
    active.push({
      label: gradeLabel(query.grade),
      href: withParams(basePath, { ...keep, grade: undefined }),
    });
  for (const kind of CATALOG_TERM_KINDS) {
    const slug = query[kind];
    if (!slug) continue;
    const term = facets.find((f) => f.kind === kind)?.terms.find((x) => x.slug === slug);
    active.push({
      label: `${t.catalog.termKinds[kind]}: ${term?.name ?? slug}`,
      href: withParams(basePath, { ...keep, [kind]: undefined }),
    });
  }
  if (keep.minPrice !== undefined || keep.maxPrice !== undefined)
    active.push({
      label: priceLabel(keep.minPrice, keep.maxPrice),
      href: withParams(basePath, { ...keep, minPrice: undefined, maxPrice: undefined }),
    });
  const clearHref = withParams(basePath, { q: query.q, sort: query.sort }) as Route;

  const radios = (
    name: 'mode' | 'type',
    options: Array<[string, string]>,
    value: string | undefined,
  ) => (
    <div className="grid gap-1.5">
      {options.map(([v, label]) => (
        <label key={v || 'any'} className={chip}>
          <input
            type="radio"
            name={name}
            value={v}
            defaultChecked={(value ?? (name === 'mode' ? 'any' : '')) === v}
            className="size-4 accent-brand-600"
          />
          {label}
        </label>
      ))}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[15.5rem_minmax(0,1fr)] lg:items-start">
      <aside aria-label={t.catalog.filters} data-testid="filters" className="lg:sticky lg:top-32">
        <FilterPanel
          activeCount={active.length}
          labels={{
            open: t.catalog.openFilters,
            close: t.catalog.closeFilters,
            title: t.catalog.filters,
          }}
        >
          <form
            id="listing-filters"
            method="get"
            action={basePath}
            className="space-y-6 p-4 pb-28 lg:rounded-2xl lg:border lg:border-ink-300/60 lg:bg-white lg:p-5 lg:pb-5 lg:shadow-sm"
            aria-label={t.catalog.filters}
          >
            {query.q && <input type="hidden" name="q" value={query.q} />}
            {onSearch && query.category && (
              <input type="hidden" name="category" value={query.category} />
            )}
            {query.sort && <input type="hidden" name="sort" value={query.sort} />}

            {categories.length > 0 && (
              <section>
                <p className={heading}>{t.catalog.category}</p>
                <ul className="space-y-0.5 text-sm" data-testid="filter-categories">
                  {onSearch && (
                    <li>
                      <Link
                        href={categoryHref(undefined)}
                        aria-current={!query.category ? 'page' : undefined}
                        className="block rounded-lg px-2.5 py-1.5 text-ink-700 hover:bg-brand-50 aria-[current=page]:bg-brand-50 aria-[current=page]:font-semibold aria-[current=page]:text-brand-800"
                      >
                        {t.nav.allCategories}
                      </Link>
                    </li>
                  )}
                  {categories.map((c) => {
                    const here = (onSearch ? query.category : currentCategory) ?? '';
                    const inBranch = c.slug === here || c.children.some((x) => x.slug === here);
                    return (
                      <li key={c.slug}>
                        <Link
                          href={categoryHref(c.slug)}
                          aria-current={c.slug === here ? 'page' : undefined}
                          className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 font-medium text-ink-900 hover:bg-brand-50 aria-[current=page]:bg-brand-50 aria-[current=page]:font-semibold aria-[current=page]:text-brand-800"
                        >
                          <span aria-hidden="true">{categoryLook(c.slug).emoji}</span>
                          <span className="flex-1">{c.name}</span>
                          {c.children.length > 0 && (
                            <ChevronRightIcon
                              className={`size-3.5 text-ink-500 transition-transform ${inBranch ? 'rotate-90' : ''}`}
                            />
                          )}
                        </Link>
                        {inBranch && c.children.length > 0 && (
                          <ul className="mt-0.5 mb-1 ml-5 space-y-0.5 border-l-2 border-brand-100 pl-2">
                            {c.children.map((x) => (
                              <li key={x.slug}>
                                <Link
                                  href={categoryHref(x.slug)}
                                  aria-current={x.slug === here ? 'page' : undefined}
                                  className="block rounded-lg px-2.5 py-1.5 text-ink-700 hover:bg-brand-50 aria-[current=page]:bg-brand-50 aria-[current=page]:font-semibold aria-[current=page]:text-brand-800"
                                >
                                  {x.name}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <fieldset>
              <legend className={heading}>{t.catalog.fulfilment}</legend>
              {radios(
                'mode',
                [
                  ['any', t.catalog.anyMode],
                  ['pickup', t.catalog.pickupOnly],
                  ['delivery', t.catalog.deliveryOnly],
                ],
                query.mode,
              )}
            </fieldset>

            {showType && (
              <fieldset>
                <legend className={heading}>{t.catalog.type}</legend>
                {radios(
                  'type',
                  [
                    ['', t.catalog.anyType],
                    ['kit', t.catalog.kitsOnly],
                    ['standard', t.catalog.itemsOnly],
                  ],
                  query.type,
                )}
              </fieldset>
            )}

            {showOwn && (
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  name="own"
                  value="1"
                  defaultChecked={query.own === '1'}
                  className="size-4 accent-brand-700"
                />
                {t.growth.ownBrandFilter}
              </label>
            )}

            {schools.length > 0 && (
              <div>
                <label htmlFor="filter-school" className={heading + ' block'}>
                  {t.catalog.school}
                </label>
                <select
                  id="filter-school"
                  name="school"
                  defaultValue={query.school ?? ''}
                  className={`gk-select ${field}`}
                >
                  <option value="">{t.catalog.anySchool}</option>
                  {schools.map((x) => (
                    <option key={x.slug} value={x.slug}>
                      {x.name} ({x.city})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {grades.length > 0 && (
              <div>
                <label htmlFor="filter-grade" className={heading + ' block'}>
                  {t.catalog.grade}
                </label>
                <select
                  id="filter-grade"
                  name="grade"
                  defaultValue={query.grade ?? ''}
                  className={`gk-select ${field}`}
                >
                  <option value="">{t.catalog.anyGrade}</option>
                  {grades.map((g) => (
                    <option key={g} value={g}>
                      {gradeLabel(g)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {facets.map((f) => {
              const value = query[f.kind];
              // A value from the URL that no active product carries still shows, so it can be seen.
              const terms =
                value && !f.terms.some((x) => x.slug === value)
                  ? [...f.terms, { name: value, slug: value, count: 0 }]
                  : f.terms;
              return (
                <div key={f.kind}>
                  <label htmlFor={`filter-${f.kind}`} className={heading + ' block'}>
                    {t.catalog.termKinds[f.kind]}
                  </label>
                  <select
                    id={`filter-${f.kind}`}
                    name={f.kind}
                    defaultValue={value ?? ''}
                    className={`gk-select ${field}`}
                  >
                    <option value="">{t.catalog.anyTerm}</option>
                    {terms.map((x) => (
                      <option key={x.slug} value={x.slug}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}

            <fieldset>
              <legend className={heading}>{t.catalog.priceRange}</legend>
              <div className="flex items-center gap-2">
                <input
                  aria-label={t.catalog.min}
                  placeholder={t.catalog.min}
                  name="minPrice"
                  inputMode="numeric"
                  defaultValue={keep.minPrice}
                  className={field}
                />
                <span aria-hidden="true" className="text-ink-500">
                  –
                </span>
                <input
                  aria-label={t.catalog.max}
                  placeholder={t.catalog.max}
                  name="maxPrice"
                  inputMode="numeric"
                  defaultValue={keep.maxPrice}
                  className={field}
                />
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {BANDS.map(([min, max]) => {
                  const on = keep.minPrice === min && keep.maxPrice === max;
                  return (
                    <li key={`${min}-${max}`}>
                      <Link
                        href={
                          withParams(basePath, { ...keep, minPrice: min, maxPrice: max }) as Route
                        }
                        aria-current={on ? 'true' : undefined}
                        className="inline-flex h-8 items-center rounded-full border border-ink-300/80 bg-white px-3 text-xs font-medium text-ink-700 hover:border-brand-300 hover:text-brand-700 aria-[current=true]:border-brand-500 aria-[current=true]:bg-brand-50 aria-[current=true]:text-brand-800"
                      >
                        {priceLabel(min, max)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </fieldset>

            <div className="fixed inset-x-0 bottom-0 flex gap-2 border-t border-ink-300/60 bg-white p-3 lg:static lg:border-0 lg:p-0">
              <Link
                href={clearHref}
                className={`${buttonVariants({ variant: 'secondary' })} flex-1 lg:flex-none`}
              >
                {t.catalog.clearFilters}
              </Link>
              <Button type="submit" className="flex-[2] lg:flex-1">
                {t.catalog.showResults}
              </Button>
            </div>
          </form>
        </FilterPanel>
      </aside>

      {/* Room below the last row on phones, so the floating Filters button can sit under it. */}
      <section aria-live="polite" className="min-w-0 space-y-4 max-lg:pb-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm text-ink-500" data-testid="result-count">
            {format(t.catalog.results, { n: result.total })}
          </h2>
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="sort" className="font-medium whitespace-nowrap text-ink-700">
              {t.catalog.sortBy}
            </label>
            <AutoSubmitSelect
              id="sort"
              name="sort"
              form="listing-sort"
              defaultValue={query.sort ?? ''}
              className={`gk-select ${field} h-9 w-auto min-w-44`}
            >
              {query.q && <option value="relevance">{t.catalog.sortRelevance}</option>}
              <option value={query.q ? 'name' : ''}>{t.catalog.sortName}</option>
              <option value="price_asc">{t.catalog.sortPriceAsc}</option>
              <option value="price_desc">{t.catalog.sortPriceDesc}</option>
              <option value="newest">{t.catalog.sortNewest}</option>
              <option value="rating">{t.catalog.sortRating}</option>
            </AutoSubmitSelect>
            <form id="listing-sort" method="get" action={basePath} className="contents">
              {Object.entries(keep).map(([k, v]) =>
                k !== 'sort' && v !== undefined ? (
                  <input key={k} type="hidden" name={k} value={String(v)} />
                ) : null,
              )}
              <noscript>
                <Button type="submit" size="sm" variant="secondary">
                  {t.catalog.sort}
                </Button>
              </noscript>
            </form>
          </div>
        </div>

        {active.length > 0 && (
          <ul className="flex flex-wrap items-center gap-2" data-testid="active-filters">
            {active.map((a) => (
              <li key={a.label}>
                <Link
                  href={a.href as Route}
                  aria-label={format(t.catalog.removeFilter, { label: a.label })}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-50 pr-2 pl-3 text-xs font-semibold text-brand-800 ring-1 ring-brand-200 transition-colors hover:bg-brand-100"
                >
                  {a.label}
                  <CloseIcon className="size-3.5" />
                </Link>
              </li>
            ))}
            <li>
              <Link
                href={clearHref}
                className="text-xs font-semibold text-ink-500 underline-offset-2 hover:text-ink-900 hover:underline"
              >
                {t.catalog.clearAll}
              </Link>
            </li>
          </ul>
        )}

        {result.items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-ink-300 bg-white p-10 text-center text-ink-700">
            <p className="text-3xl" aria-hidden="true">
              🔍
            </p>
            <p className="mt-2">
              {result.locationFiltered && pincode
                ? format(t.catalog.noResultsHere, { pincode })
                : t.catalog.noResults}
            </p>
            {active.length > 0 && (
              <Link
                href={clearHref}
                className={`${buttonVariants({ variant: 'secondary', size: 'sm' })} mt-4`}
              >
                {t.catalog.clearAll}
              </Link>
            )}
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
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
