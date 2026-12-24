import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { DomainError, getSchoolPage, publishedBooklists, type SchoolPage } from '@gk/core';
import { gradeLabel, gradeSchema } from '@gk/validators';
import { ProductCard } from '@/components/catalog/product-card';
import { BooklistCard } from '@/components/growth/booklist-card';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

async function load(
  slug: string,
  grade: number | null,
  pincode: string | null,
): Promise<SchoolPage> {
  try {
    return await getSchoolPage(db(), slug, grade, { pincode });
  } catch (e) {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({
  params,
}: PageProps<'/schools/[slug]'>): Promise<Metadata> {
  await classesReady();
  const page = await load((await params).slug, null, null);
  const description = format(t.seo.schoolDescription, {
    school: page.school.name,
    city: page.school.city,
  });
  return {
    title: page.school.name,
    description,
    alternates: { canonical: `/schools/${page.school.slug}` },
    openGraph: { title: page.school.name, description, url: `/schools/${page.school.slug}` },
  };
}

export default async function SchoolPageView({
  params,
  searchParams,
}: PageProps<'/schools/[slug]'>) {
  const { slug } = await params;
  const sp = await searchParams;
  const g = gradeSchema.safeParse(Number(typeof sp.grade === 'string' ? sp.grade : NaN));
  const loc = await currentLocation();
  const page = await load(slug, g.success ? g.data : null, loc?.pincode ?? null);
  const lists = await publishedBooklists(db(), { schoolId: page.school.id });
  const s = storage();
  const img = (k: string | null) => (k ? s.publicUrl(k) : null);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{page.school.name}</h1>
        <p className="text-ink-500">
          {page.school.city}
          {page.school.board ? ` · ${page.school.board}` : ''}
        </p>
      </div>
      {lists.length > 0 && (
        <section aria-labelledby="lists">
          <h2 id="lists" className="mb-2 text-sm font-semibold">
            {t.growth.booklists.shopTitle}
          </h2>
          <ul
            className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6"
            data-testid="school-booklists"
          >
            {lists.map((b) => (
              <li key={b.id}>
                <BooklistCard b={b} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <nav aria-label={t.catalog.selectClass}>
        <h2 className="mb-2 text-sm font-semibold">{t.catalog.selectClass}</h2>
        <ul className="flex flex-wrap gap-2">
          {page.grades.map((gr) => (
            <li key={gr}>
              <Link
                href={`/schools/${slug}?grade=${gr}` as Route}
                aria-current={page.grade === gr ? 'page' : undefined}
                className={`rounded-full border px-3 py-1 text-sm ${page.grade === gr ? 'border-brand-600 bg-brand-50 font-medium text-brand-700' : 'border-ink-300'}`}
              >
                {gradeLabel(gr)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {page.grade != null && (
        <>
          <section aria-labelledby="kit">
            <h2 id="kit" className="mb-3 text-lg font-semibold">
              {t.catalog.recommendedKit}
            </h2>
            {page.kits.length ? (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {page.kits.map((k) => (
                  <li key={k.id}>
                    <ProductCard product={k} imageUrl={img(k.imageKey)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-700">{t.catalog.noKitForClass}</p>
            )}
          </section>
          <section aria-labelledby="booklist">
            <h2 id="booklist" className="mb-3 text-lg font-semibold">
              {t.catalog.booklist}
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {page.booklist.map((p) => (
                <li key={p.id}>
                  <ProductCard product={p} imageUrl={img(p.imageKey)} />
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
