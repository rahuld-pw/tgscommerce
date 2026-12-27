import { SeasonBanner } from '@/components/season/season-banner';
import { currentSeason } from '@/server/season';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { publishedBooklists } from '@gk/core';
import { BooklistCard } from '@/components/growth/booklist-card';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { classesReady } from '@/server/classes';

const B = t.growth.booklists;

export const revalidate = 60;
export const metadata: Metadata = {
  title: B.shopTitle,
  description: B.shopIntro,
  alternates: { canonical: '/booklists' },
};

/** Every published school booklist, grouped by school. */
export default async function BooklistsPage() {
  await classesReady();
  const [lists, season] = await Promise.all([publishedBooklists(db()), currentSeason()]);
  const bySchool = Map.groupBy(lists, (b) => b.schoolName);
  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-indigo-600 px-6 py-10 text-white shadow-lg sm:px-10">
        <div
          className="absolute -right-16 -top-16 size-64 rounded-full bg-white/10 blur-2xl"
          aria-hidden
        />
        <h1 className="font-display text-3xl font-bold sm:text-4xl">{B.shopTitle}</h1>
        <p className="mt-2 max-w-xl text-brand-50">{B.shopIntro}</p>
      </header>
      {season && <SeasonBanner {...season} now={new Date().toISOString()} />}
      {lists.length === 0 && <p className="text-ink-500">{B.noneShop}</p>}
      {[...bySchool.entries()].map(([school, rows]) => (
        <section key={school} aria-labelledby={`s-${rows[0]!.schoolId}`}>
          <h2 id={`s-${rows[0]!.schoolId}`} className="mb-3 text-lg font-semibold">
            <Link
              href={`/schools/${rows[0]!.schoolSlug}` as Route}
              className="hover:text-brand-700"
            >
              {school}
            </Link>
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {rows.map((b) => (
              <li key={b.id}>
                <BooklistCard b={b} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
