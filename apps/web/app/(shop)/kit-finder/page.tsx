import type { Metadata } from 'next';
import Link from 'next/link';
import type { Route } from 'next';
import { finderClasses, finderResult, listSchools } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { ProductCard } from '@/components/catalog/product-card';
import { FinderAdd } from '@/components/discover/finder-add';
import { SchoolFilter } from '@/components/discover/school-filter';
import {
  ArrowRightIcon,
  BookIcon,
  CheckIcon,
  ChevronLeftIcon,
  KitIcon,
  SchoolIcon,
} from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { classesReady } from '@/server/classes';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';

const F = t.discover.finder;

export const metadata: Metadata = {
  title: F.title,
  description: F.intro,
  alternates: { canonical: '/kit-finder' },
};

const TINTS = [
  'from-brand-400 to-brand-600',
  'from-accent-500 to-accent-700',
  'from-emerald-400 to-emerald-600',
  'from-sky-400 to-sky-600',
  'from-rose-400 to-rose-600',
  'from-amber-400 to-amber-600',
];
const CLASS_EMOJI = ['🧸', '🖍️', '🎨', '✏️', '📏', '📐', '🔬', '🧪', '🌍', '📊', '🧮', '🎓'];

function Steps({ at }: { at: 1 | 2 | 3 }) {
  const steps = [F.step1, F.step2, F.step3];
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label={F.title}>
      {steps.map((s, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        const done = n < at;
        return (
          <li
            key={s}
            className="flex items-center gap-2"
            aria-current={n === at ? 'step' : undefined}
          >
            <span
              className={`grid size-7 place-items-center rounded-full text-xs font-bold transition ${
                done
                  ? 'bg-success text-white'
                  : n === at
                    ? 'bg-brand-600 text-white ring-4 ring-brand-100'
                    : 'bg-ink-100 text-ink-500'
              }`}
            >
              {done ? <CheckIcon className="size-4" /> : n}
            </span>
            <span className={n === at ? 'font-bold text-ink-900' : 'text-ink-500'}>{s}</span>
            {i < 2 && <span aria-hidden className="mx-1 h-px w-6 bg-ink-300" />}
          </li>
        );
      })}
    </ol>
  );
}

/** Kit finder (D-187): school → class → the class's lists and kits, one tap to add a list. */
export default async function KitFinderPage({ searchParams }: PageProps<'/kit-finder'>) {
  await classesReady();
  const sp = await searchParams;
  const schoolSlug = typeof sp.school === 'string' ? sp.school : null;
  const grade =
    typeof sp.grade === 'string' && /^-?\d{1,2}$/.test(sp.grade) ? Number(sp.grade) : null;
  const schools = await listSchools(db());
  const school = schoolSlug ? (schools.find((s) => s.slug === schoolSlug) ?? null) : null;
  const at: 1 | 2 | 3 = !school ? 1 : grade == null ? 2 : 3;
  const loc = await currentLocation();
  const classes = school ? await finderClasses(db(), school.id) : [];
  const result =
    school && grade != null
      ? await finderResult(db(), { schoolSlug: school.slug, grade, pincode: loc?.pincode ?? null })
      : null;
  const st = storage();

  return (
    <div className="space-y-8">
      <section className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-brand-500 via-brand-600 to-accent-700 px-6 py-8 text-white shadow-[var(--shadow-lift)] sm:px-10 sm:py-10">
        <span
          aria-hidden
          className="absolute -top-16 -right-10 size-56 rounded-full bg-white/10 blur-xl"
        />
        <span
          aria-hidden
          className="absolute right-8 bottom-4 hidden animate-[gk-float_4s_ease-in-out_infinite] text-7xl sm:block"
        >
          🎒
        </span>
        <h1 className="relative font-display text-3xl font-extrabold sm:text-4xl">{F.title}</h1>
        <p className="relative mt-2 max-w-xl text-white/85">{F.intro}</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Steps at={at} />
        {at > 1 && (
          <Link
            href={(at === 3 ? `/kit-finder?school=${school!.slug}` : '/kit-finder') as Route}
            className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
          >
            <ChevronLeftIcon className="size-4" />
            {F.back}
          </Link>
        )}
      </div>

      {at === 1 && (
        <SchoolFilter>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="finder-schools">
            {schools.map((s, i) => (
              <li key={s.id} data-school={`${s.name} ${s.city}`.toLowerCase()}>
                <Link
                  href={`/kit-finder?school=${s.slug}` as Route}
                  className="group flex items-center gap-4 rounded-2xl bg-white p-4 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50 transition hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] hover:ring-brand-300"
                >
                  <span
                    className={`grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white ${TINTS[i % TINTS.length]}`}
                  >
                    <SchoolIcon className="size-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-ink-900">{s.name}</span>
                    <span className="block text-sm text-ink-500">
                      {s.city}
                      {s.board ? ` · ${s.board}` : ''}
                    </span>
                  </span>
                  <ArrowRightIcon className="size-5 text-ink-300 transition group-hover:translate-x-1 group-hover:text-brand-600" />
                </Link>
              </li>
            ))}
            <li data-none hidden className="text-ink-500">
              {F.noSchools}
            </li>
          </ul>
        </SchoolFilter>
      )}

      {at === 2 && school && (
        <section className="space-y-4">
          <p className="text-lg font-semibold text-ink-900">
            {school.name} <span className="font-normal text-ink-500">· {school.city}</span>
          </p>
          {classes.length === 0 ? (
            <p className="rounded-2xl bg-white p-6 text-ink-700 ring-1 ring-ink-300/50">
              {F.noClasses}
            </p>
          ) : (
            <ul
              className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
              data-testid="finder-classes"
            >
              {classes.map((c, i) => (
                <li key={c.grade}>
                  <Link
                    href={`/kit-finder?school=${school.slug}&grade=${c.grade}` as Route}
                    className={`group flex h-full flex-col items-start gap-2 rounded-2xl bg-gradient-to-br p-4 text-white shadow-[var(--shadow-card)] transition hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] ${TINTS[i % TINTS.length]}`}
                  >
                    <span
                      aria-hidden
                      className="text-3xl transition-transform group-hover:scale-110 group-hover:-rotate-6"
                    >
                      {CLASS_EMOJI[Math.min(CLASS_EMOJI.length - 1, Math.max(0, c.grade + 2))]}
                    </span>
                    <span className="text-lg font-extrabold">{gradeLabel(c.grade)}</span>
                    <span className="text-xs text-white/85">
                      {[
                        c.lists ? `${c.lists} ${F.booklist.toLowerCase()}` : null,
                        c.kits ? `${c.kits} ${t.catalog.schoolKits.toLowerCase()}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {at === 3 && result && (
        <section className="space-y-6" data-testid="finder-result">
          <p className="text-lg font-semibold text-ink-900">
            {result.school.name} ·{' '}
            <span className="text-brand-700">{gradeLabel(result.grade)}</span>
          </p>
          {!loc && (
            <p className="rounded-xl bg-brand-50 p-3 text-sm font-medium text-brand-800">
              {F.needLocation}
            </p>
          )}
          {result.lists.length === 0 && result.kits.length === 0 && (
            <p className="rounded-2xl bg-white p-6 text-ink-700 ring-1 ring-ink-300/50">
              {F.nothing}
            </p>
          )}
          {result.lists.map((b) => (
            <article
              key={b.id}
              className="grid gap-4 rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50 sm:grid-cols-[1fr_18rem] sm:items-center sm:p-6"
            >
              <div className="flex items-start gap-4">
                <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-brand-100 text-brand-700">
                  <BookIcon className="size-7" />
                </span>
                <div>
                  <p className="text-xs font-bold tracking-wide text-brand-700 uppercase">
                    {F.booklist} · {b.academicYear}
                  </p>
                  <h2 className="text-xl font-bold text-ink-900">{b.title}</h2>
                  <p className="text-sm text-ink-500">{format(F.items, { n: b.itemCount })}</p>
                  <Link
                    href={`/booklists/${b.id}` as Route}
                    className="mt-1 inline-block text-sm font-semibold text-brand-700 hover:underline"
                  >
                    {F.viewList}
                  </Link>
                </div>
              </div>
              <FinderAdd booklistId={b.id} />
            </article>
          ))}
          {result.kits.length > 0 && (
            <div className="space-y-3">
              <h2 className="flex items-center gap-2 text-xl font-bold text-ink-900">
                <KitIcon className="size-6 text-accent-600" />
                {F.kits}
              </h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {result.kits.map((p) => (
                  <li key={p.id}>
                    <ProductCard
                      product={p}
                      imageUrl={p.imageKey ? st.publicUrl(p.imageKey) : null}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
