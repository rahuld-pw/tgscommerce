import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { getCategoryBySlug, listCategoryTree, listProducts } from '@gk/core';
import { Listing } from '@/components/catalog/listing';
import { listingQuery, toListFilters } from '@/lib/search-params';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: PageProps<'/c/[slug]'>): Promise<Metadata> {
  const cat = await getCategoryBySlug(db(), (await params).slug);
  return { title: cat?.name ?? 'Category' };
}

export default async function CategoryPage({ params, searchParams }: PageProps<'/c/[slug]'>) {
  const { slug } = await params;
  const category = await getCategoryBySlug(db(), slug);
  if (!category) notFound();
  const query = listingQuery(await searchParams);
  const loc = await currentLocation();
  const [result, tree] = await Promise.all([
    listProducts(
      db(),
      { ...toListFilters(query), categorySlug: slug },
      { pincode: loc?.pincode ?? null },
    ),
    listCategoryTree(db()),
  ]);
  const root = tree.find((c) => category.path === c.path || category.path.startsWith(`${c.path}/`));
  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-500">
        <Link href="/" className="hover:underline">
          Home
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
      <h1 className="text-2xl font-bold">{category.name}</h1>
      {root && root.children.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm">
          {root.children.map((c) => (
            <li key={c.id}>
              <Link
                href={`/c/${c.slug}` as Route}
                className={`rounded-full border px-3 py-1 ${c.slug === slug ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-ink-300'}`}
                aria-current={c.slug === slug ? 'page' : undefined}
              >
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Listing
        basePath={`/c/${slug}`}
        query={query}
        result={result}
        pincode={loc?.pincode ?? null}
      />
    </div>
  );
}
