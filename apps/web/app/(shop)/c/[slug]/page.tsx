import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { getCategoryBySlug, listProducts } from '@gk/core';
import { Listing } from '@/components/catalog/listing';
import { categoryLook } from '@/lib/category-look';
import { format, t } from '@/lib/i18n';
import { listingQuery, toListFilters } from '@/lib/search-params';
import { categoryTree, scopeFacets, scopedSchools, menuCategories } from '@/server/categories';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps<'/c/[slug]'>): Promise<Metadata> {
  await classesReady();
  const cat = await getCategoryBySlug(db(), (await params).slug);
  if (!cat) return { title: 'Category', robots: { index: false } };
  const description = format(t.seo.categoryDescription, { name: cat.name });
  return {
    title: cat.name,
    description,
    // Filtered and paged views point at the plain category page.
    alternates: { canonical: `/c/${cat.slug}` },
    openGraph: { title: cat.name, description, url: `/c/${cat.slug}` },
  };
}

export default async function CategoryPage({ params, searchParams }: PageProps<'/c/[slug]'>) {
  const { slug } = await params;
  const category = await getCategoryBySlug(db(), slug);
  if (!category) notFound();
  const loc = await currentLocation();
  const query = listingQuery(await searchParams, loc ? await shopMode() : undefined);
  const [result, tree, menu, scope] = await Promise.all([
    listProducts(
      db(),
      { ...toListFilters(query), categorySlug: slug },
      { pincode: loc?.pincode ?? null },
    ),
    categoryTree(),
    menuCategories(),
    scopeFacets({ categorySlug: slug }),
  ]);
  const schools = await scopedSchools(scope, query.school);
  const root = tree.find((c) => category.path === c.path || category.path.startsWith(`${c.path}/`));
  const look = categoryLook(root?.slug ?? slug);
  return (
    <div className="space-y-5">
      <div
        className={`overflow-hidden rounded-3xl bg-gradient-to-br px-5 py-6 sm:px-8 sm:py-8 ${look.tint}`}
      >
        <nav aria-label="Breadcrumb" className="text-sm opacity-80">
          <Link href="/" className="hover:underline">
            {t.nav.home}
          </Link>
          {root && root.slug !== slug && (
            <>
              {' / '}
              <Link href={`/c/${root.slug}` as Route} className="hover:underline">
                {root.name}
              </Link>
            </>
          )}
        </nav>
        <h1 className="mt-1 flex items-center gap-3 font-display text-2xl font-extrabold tracking-tight text-ink-900 sm:text-3xl">
          <span aria-hidden="true">{look.emoji}</span>
          {category.name}
        </h1>
        {root && root.children.length > 0 && (
          <ul className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1 text-sm">
            {[
              { id: root.id, slug: root.slug, name: format(t.nav.viewAll, { name: root.name }) },
              ...root.children,
            ].map((c) => (
              <li key={c.id} className="shrink-0">
                <Link
                  href={`/c/${c.slug}` as Route}
                  className={`inline-flex h-9 items-center rounded-full px-4 font-medium shadow-sm ring-1 transition-colors ${c.slug === slug ? 'bg-ink-900 text-white ring-ink-900' : 'bg-white/90 text-ink-900 ring-black/5 hover:bg-white'}`}
                  aria-current={c.slug === slug ? 'page' : undefined}
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Listing
        basePath={`/c/${slug}`}
        query={query}
        result={result}
        pincode={loc?.pincode ?? null}
        categories={menu}
        currentCategory={slug}
        facets={scope.terms}
        available={scope}
        schools={schools}
      />
    </div>
  );
}
