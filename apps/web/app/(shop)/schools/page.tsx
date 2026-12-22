import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { listSchools } from '@gk/core';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Schools',
  description: t.seo.schoolsDescription,
  alternates: { canonical: '/schools' },
};

export default async function SchoolsPage() {
  const schools = await listSchools(db());
  const byCity = Map.groupBy(schools, (s) => s.city);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t.catalog.shopBySchool}</h1>
      {[...byCity].map(([city, list]) => (
        <section key={city} aria-labelledby={`city-${city}`}>
          <h2 id={`city-${city}`} className="mb-2 text-lg font-semibold">
            {city}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {list.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/schools/${s.slug}` as Route}
                  className="block rounded-lg border border-ink-300 bg-white p-4 hover:border-brand-600"
                >
                  <p className="font-medium">{s.name}</p>
                  {s.board && <p className="text-sm text-ink-500">{s.board}</p>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
