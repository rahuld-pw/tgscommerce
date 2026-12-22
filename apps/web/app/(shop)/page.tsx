import Link from 'next/link';
import type { Route } from 'next';
import type { ComponentType, SVGProps } from 'react';
import { listCategoryTree, listProducts, listSchools } from '@gk/core';
import { ProductCard } from '@/components/catalog/product-card';
import {
  ArrowRightIcon,
  ReturnIcon,
  SchoolIcon,
  ShieldIcon,
  StoreIcon,
  TruckIcon,
} from '@/components/icons';
import { MarketingHero } from '@/components/marketing/hero';
import { categoryLook } from '@/lib/category-look';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { cachedHomeMarketing } from '@/server/marketing';
import { storage } from '@/server/services';
import { siteJsonLd } from '@/server/seo';
import { JsonLd } from '@/components/seo/json-ld';

export const dynamic = 'force-dynamic';

const SCHOOL_TINTS = [
  'from-brand-400 to-brand-700',
  'from-accent-500 to-accent-700',
  'from-emerald-500 to-emerald-700',
  'from-sky-500 to-sky-700',
];

/** "Gurukulam School, Bengaluru North" → "BN": skip the words every school shares. */
function initials(name: string): string {
  const words = name
    .replace(/gurukulam|school|,/gi, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return name.slice(0, 2).toUpperCase();
  return words
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');
}

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function SectionHeading({
  id,
  title,
  intro,
  href,
}: {
  id: string;
  title: string;
  intro: string;
  href?: Route;
}) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        <h2 id={id} className="text-2xl font-bold text-ink-900">
          {title}
        </h2>
        <p className="mt-1 text-sm text-ink-500">{intro}</p>
      </div>
      {href && (
        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-700 hover:gap-2 hover:underline"
        >
          {t.home.viewAll}
          <ArrowRightIcon className="size-4 transition-all" />
        </Link>
      )}
    </div>
  );
}

export default async function HomePage() {
  const loc = await currentLocation();
  const [categories, schools, kits, marketing] = await Promise.all([
    listCategoryTree(db()),
    listSchools(db()),
    listProducts(
      db(),
      {
        type: 'kit',
        pageSize: 8,
        mode: loc && (await shopMode()) === 'pickup' ? 'pickup' : undefined,
      },
      { pincode: loc?.pincode ?? null },
    ),
    cachedHomeMarketing(loc?.pincode ?? null),
  ]);
  const hasSlides = marketing.slides.length > 0;
  const s = storage();
  const trust: Array<{ icon: Icon; title: string; hint: string }> = [
    { icon: ShieldIcon, title: t.home.trustKits, hint: t.home.trustKitsHint },
    { icon: StoreIcon, title: t.home.trustPickup, hint: t.home.trustPickupHint },
    { icon: TruckIcon, title: t.home.trustDelivery, hint: t.home.trustDeliveryHint },
    { icon: ReturnIcon, title: t.home.trustReturns, hint: t.home.trustReturnsHint },
  ];
  const steps = [
    { title: t.home.step1Title, body: t.home.step1Body },
    { title: t.home.step2Title, body: t.home.step2Body },
    { title: t.home.step3Title, body: t.home.step3Body },
  ];

  const ld = await siteJsonLd();
  return (
    <div className="space-y-16">
      <JsonLd data={ld} />
      <MarketingHero slides={marketing.slides} sponsored={marketing.sponsored} />
      <section className="relative -mt-2 overflow-hidden rounded-[28px] bg-gradient-to-br from-brand-50 via-white to-accent-50 px-5 py-9 ring-1 ring-brand-100 sm:px-10 sm:py-12 lg:py-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-brand-200/50 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 size-80 rounded-full bg-accent-100/70 blur-3xl"
        />
        <div
          className={`relative grid items-center gap-10 ${hasSlides ? '' : 'lg:grid-cols-[1.15fr_1fr]'}`}
        >
          <div className="animate-rise space-y-6">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-brand-700 shadow-sm ring-1 ring-brand-100">
              <span className="size-1.5 rounded-full bg-brand-500" aria-hidden="true" />
              {t.home.eyebrow}
            </p>
            <h1 className="text-[2.1rem] leading-[1.1] font-extrabold text-ink-900 sm:text-5xl">
              {t.home.title}
            </h1>
            <p className="max-w-xl text-base text-ink-700 sm:text-lg">{t.home.subtitle}</p>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/schools"
                className="inline-flex h-12 items-center gap-2 rounded-full bg-brand-600 px-6 text-base font-semibold text-white shadow-[var(--shadow-lift)] transition hover:-translate-y-0.5 hover:bg-brand-700"
              >
                <SchoolIcon className="size-5" />
                {t.home.findSchool}
              </Link>
              <Link
                href="/search"
                className="inline-flex h-12 items-center gap-2 rounded-full border border-ink-300 bg-white px-6 text-base font-semibold text-ink-900 transition hover:border-brand-400 hover:text-brand-700"
              >
                {t.home.browseAll}
                <ArrowRightIcon className="size-4" />
              </Link>
            </div>
            {!loc && (
              <p className="text-sm font-medium text-brand-700">{t.location.noLocationBanner}</p>
            )}
          </div>
          <div
            role="img"
            aria-label={t.home.heroArt}
            className={`relative mx-auto hidden w-full max-w-sm animate-rise grid-cols-2 gap-4 [animation-delay:120ms] ${hasSlides ? '' : 'sm:grid'}`}
          >
            {[
              ['🎒', 'bg-white rotate-[-4deg]'],
              ['📚', 'bg-accent-100 translate-y-6 rotate-[3deg]'],
              ['✏️', 'bg-brand-100 rotate-[2deg]'],
              ['📐', 'bg-white translate-y-6 rotate-[-3deg]'],
            ].map(([emoji, cls]) => (
              <span
                key={emoji}
                aria-hidden="true"
                className={`grid aspect-square place-items-center rounded-3xl text-6xl shadow-[var(--shadow-lift)] ring-1 ring-black/5 ${cls}`}
              >
                {emoji}
              </span>
            ))}
          </div>
        </div>
        <ul className="relative mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {trust.map(({ icon: I, title, hint }) => (
            <li
              key={title}
              className="flex items-center gap-3 rounded-2xl bg-white/80 p-3 ring-1 ring-ink-300/50 backdrop-blur"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                <I className="size-5" />
              </span>
              <span>
                <span className="block text-sm font-semibold text-ink-900">{title}</span>
                <span className="block text-xs text-ink-500">{hint}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="cats">
        <SectionHeading id="cats" title={t.catalog.shopByCategory} intro={t.home.categoriesIntro} />
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {categories.map((c) => {
            const look = categoryLook(c.slug);
            return (
              <li key={c.id}>
                <Link
                  href={`/c/${c.slug}` as Route}
                  className={`group flex h-full flex-col gap-3 rounded-2xl bg-gradient-to-br p-5 ring-1 ring-black/5 transition duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] ${look.tint}`}
                >
                  <span
                    aria-hidden="true"
                    className="grid size-14 place-items-center rounded-2xl bg-white/80 text-3xl shadow-sm transition-transform duration-300 group-hover:scale-110 group-hover:rotate-[-6deg]"
                  >
                    {look.emoji}
                  </span>
                  <h3 className="text-base font-bold text-ink-900">{c.name}</h3>
                  {c.children.length > 0 && (
                    <p className="text-xs text-ink-700/80">
                      {c.children.map((ch) => ch.name).join(' · ')}
                    </p>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      {kits.items.length > 0 && (
        <section aria-labelledby="kits">
          <SectionHeading
            id="kits"
            title={t.catalog.schoolKits}
            intro={t.home.kitsIntro}
            href={'/search?type=kit' as Route}
          />
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {kits.items.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="schools">
        <SectionHeading
          id="schools"
          title={t.catalog.shopBySchool}
          intro={t.home.schoolsIntro}
          href="/schools"
        />
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {schools.map((sc, i) => (
            <li key={sc.id} className="min-w-0">
              <Link
                href={`/schools/${sc.slug}` as Route}
                className="group flex items-center gap-4 rounded-2xl border border-ink-300/70 bg-white p-4 shadow-[var(--shadow-card)] transition duration-200 hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-[var(--shadow-lift)]"
              >
                <span
                  aria-hidden="true"
                  className={`grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-br font-display text-base font-extrabold text-white ${SCHOOL_TINTS[i % SCHOOL_TINTS.length]}`}
                >
                  {initials(sc.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block leading-snug font-semibold text-ink-900">{sc.name}</span>
                  <span className="block text-sm text-ink-500">
                    {sc.city}
                    {sc.board ? ` · ${sc.board}` : ''}
                  </span>
                </span>
                <ArrowRightIcon className="size-5 text-ink-300 transition group-hover:translate-x-1 group-hover:text-brand-600" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="how"
        className="rounded-[28px] bg-ink-900 px-6 py-10 text-white sm:px-10"
      >
        <h2 id="how" className="text-2xl font-bold">
          {t.home.howTitle}
        </h2>
        <ol className="mt-8 grid gap-6 md:grid-cols-3">
          {steps.map((st, i) => (
            <li key={st.title} className="relative rounded-2xl bg-white/5 p-5 ring-1 ring-white/10">
              <span className="font-display text-4xl font-extrabold text-brand-400">{i + 1}</span>
              <h3 className="mt-3 text-lg font-bold">{st.title}</h3>
              <p className="mt-1 text-sm text-white/70">{st.body}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
