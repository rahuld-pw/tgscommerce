import Link from 'next/link';
import type { Route } from 'next';
import type { ComponentType, SVGProps } from 'react';
import {
  dealOfTheDay,
  featuredReviews,
  listCategoryTree,
  listProducts,
  listSchools,
} from '@gk/core';
import { activeGrades, gradeLabel } from '@gk/validators';
import { DealOfDay } from '@/components/discover/deal-of-day';
import { SeasonBanner } from '@/components/season/season-banner';
import { currentSeason } from '@/server/season';
import { RecentlyViewed } from '@/components/catalog/recently-viewed';
import { Stars } from '@/components/reviews/stars';
import { classesReady } from '@/server/classes';
import { format } from '@/lib/i18n';
import { ProductCard } from '@/components/catalog/product-card';
import {
  ArrowRightIcon,
  BookIcon,
  GiftIcon,
  KitIcon,
  ReceiptIcon,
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

/** Share of the MRP saved at the shelf price (display order only; prices come from the server). */
function savedShare(p: {
  pricePaise: number;
  mrpPaise: number;
  offer: { pricePaise: number } | null;
}) {
  const price = p.offer?.pricePaise ?? p.pricePaise;
  return p.mrpPaise > 0 ? (p.mrpPaise - price) / p.mrpPaise : 0;
}

/** A product row: a swipeable strip on phones, a grid from `sm` up. */
function ProductRow({ children }: { children: React.ReactNode }) {
  return (
    <ul className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-4 [&>li]:w-[46%] [&>li]:shrink-0 [&>li]:snap-start sm:[&>li]:w-auto">
      {children}
    </ul>
  );
}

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

const CLASS_LOOK = [
  ['🧸', 'from-pink-100 to-rose-200'],
  ['🖍️', 'from-amber-100 to-orange-200'],
  ['🎨', 'from-lime-100 to-emerald-200'],
  ['✏️', 'from-sky-100 to-indigo-200'],
  ['📏', 'from-violet-100 to-fuchsia-200'],
  ['📐', 'from-teal-100 to-cyan-200'],
] as const;

export default async function HomePage() {
  await classesReady();
  const loc = await currentLocation();
  const pickupOnly = loc && (await shopMode()) === 'pickup' ? ('pickup' as const) : undefined;
  const [categories, schools, kits, marketing, items, deal, reviews] = await Promise.all([
    listCategoryTree(db()),
    listSchools(db()),
    listProducts(
      db(),
      {
        type: 'kit',
        pageSize: 8,
        mode: pickupOnly,
      },
      { pincode: loc?.pincode ?? null },
    ),
    cachedHomeMarketing(loc?.pincode ?? null),
    listProducts(
      db(),
      { type: 'standard', pageSize: 24, mode: pickupOnly },
      { pincode: loc?.pincode ?? null },
    ),
    dealOfTheDay(db(), { pincode: loc?.pincode ?? null }),
    featuredReviews(db(), 8),
  ]);
  const season = await currentSeason();
  const grades = activeGrades();
  const byDeal = [...items.items].sort((a, b) => savedShare(b) - savedShare(a));
  const deals = byDeal.filter((p) => savedShare(p) >= 0.1).slice(0, 8);
  const dealIds = new Set(deals.map((p) => p.id));
  const essentials = items.items.filter((p) => !dealIds.has(p.id)).slice(0, 8);
  const quick: Array<{ href: Route; icon: Icon; title: string; hint: string; tone: string }> = [
    {
      href: '/booklists',
      icon: BookIcon,
      title: t.home.quickBooklists,
      hint: t.home.quickBooklistsHint,
      tone: 'bg-brand-100 text-brand-700',
    },
    {
      href: '/search?type=kit' as Route,
      icon: KitIcon,
      title: t.home.quickKits,
      hint: t.home.quickKitsHint,
      tone: 'bg-accent-100 text-accent-700',
    },
    {
      href: '/account/rewards',
      icon: GiftIcon,
      title: t.home.quickRewards,
      hint: t.home.quickRewardsHint,
      tone: 'bg-rose-100 text-rose-700',
    },
    {
      href: '/account/orders',
      icon: ReceiptIcon,
      title: t.home.quickTrack,
      hint: t.home.quickTrackHint,
      tone: 'bg-emerald-100 text-emerald-700',
    },
  ];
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
    // Phones: sit the hero closer to the header than main's padding would (D-147).
    <div className="-mt-5 space-y-12 sm:-mt-6 sm:space-y-16">
      <JsonLd data={ld} />
      <MarketingHero slides={marketing.slides} sponsored={marketing.sponsored} />
      <section
        className={`relative overflow-hidden rounded-[28px] bg-gradient-to-br from-brand-50 via-white to-accent-50 ring-1 ring-brand-100 ${
          hasSlides
            ? '-mt-4 px-5 py-6 sm:px-8 sm:py-8'
            : '-mt-2 px-5 py-9 sm:px-10 sm:py-12 lg:py-16'
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-brand-200/50 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 size-80 rounded-full bg-accent-100/70 blur-3xl"
        />
        <div
          className={`relative grid items-center ${hasSlides ? 'gap-6 lg:grid-cols-[1.2fr_1fr]' : 'gap-10 lg:grid-cols-[1.15fr_1fr]'}`}
        >
          <div className={`animate-rise ${hasSlides ? 'space-y-4' : 'space-y-6'}`}>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-brand-700 shadow-sm ring-1 ring-brand-100">
              <span className="size-1.5 rounded-full bg-brand-500" aria-hidden="true" />
              {t.home.eyebrow}
            </p>
            <h1
              className={`leading-[1.1] font-extrabold text-ink-900 ${
                hasSlides ? 'text-2xl sm:text-3xl' : 'text-[2.1rem] sm:text-5xl'
              }`}
            >
              {t.home.title}
            </h1>
            <p
              className={`max-w-xl text-ink-700 ${hasSlides ? 'text-sm sm:text-base' : 'text-base sm:text-lg'}`}
            >
              {t.home.subtitle}
            </p>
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
        <ul
          className={`relative grid gap-3 sm:grid-cols-2 ${hasSlides ? 'mt-6 lg:mt-0 lg:absolute lg:top-1/2 lg:right-8 lg:w-[38%] lg:-translate-y-1/2' : 'mt-10 lg:grid-cols-4'}`}
        >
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

      <nav aria-label={t.home.quickLinks} className="-mt-4 sm:-mt-6">
        <ul className="grid grid-cols-4 gap-2 sm:gap-4">
          {quick.map(({ href, icon: I, title, hint, tone }) => (
            <li key={title}>
              <Link
                href={href}
                className="group flex h-full flex-col items-center gap-2 rounded-2xl p-2 text-center transition hover:-translate-y-0.5 sm:flex-row sm:bg-white sm:p-4 sm:text-left sm:shadow-[var(--shadow-card)] sm:ring-1 sm:ring-ink-300/50 sm:hover:shadow-[var(--shadow-lift)]"
              >
                <span
                  className={`grid size-14 shrink-0 place-items-center rounded-2xl transition-transform group-hover:scale-105 sm:size-12 ${tone}`}
                >
                  <I className="size-6" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs leading-tight font-semibold text-ink-900 sm:text-sm">
                    {title}
                  </span>
                  <span className="hidden text-xs text-ink-500 sm:block">{hint}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {season && <SeasonBanner {...season} now={new Date().toISOString()} />}

      {deal && (
        <DealOfDay
          product={deal.product}
          imageUrl={deal.product.imageKey ? s.publicUrl(deal.product.imageKey) : null}
          endsAt={deal.endsAt}
          now={new Date().toISOString()}
        />
      )}

      <RecentlyViewed />

      {deals.length > 0 && (
        <section data-reveal aria-labelledby="deals">
          <SectionHeading
            id="deals"
            title={pickupOnly ? t.home.pickupTitle : t.home.dealsTitle}
            intro={t.home.dealsIntro}
            href={'/search' as Route}
          />
          <ProductRow>
            {deals.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ProductRow>
        </section>
      )}

      <section data-reveal aria-labelledby="classes" data-testid="shop-by-class">
        <SectionHeading
          id="classes"
          title={t.discover.finder.tileClass}
          intro={t.discover.finder.tileClassIntro}
        />
        <ul className="relative -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-5 sm:overflow-visible sm:px-0 lg:grid-cols-8">
          {grades.map((g, i) => {
            const [emoji, tint] = CLASS_LOOK[i % CLASS_LOOK.length]!;
            return (
              <li key={g} className="w-24 shrink-0 snap-start sm:w-auto">
                <Link
                  href={`/search?grade=${g}` as Route}
                  className={`group flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-br p-2 text-center ring-1 ring-black/5 transition duration-200 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)] ${tint}`}
                >
                  <span
                    aria-hidden
                    className="text-3xl transition-transform duration-300 group-hover:scale-125 group-hover:-rotate-12"
                  >
                    {emoji}
                  </span>
                  <span className="text-xs leading-tight font-bold text-ink-900 sm:text-sm">
                    {gradeLabel(g)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <Link
        href="/kit-finder"
        data-reveal
        className="group relative flex flex-col items-start gap-4 overflow-hidden rounded-[28px] bg-gradient-to-br from-accent-600 via-accent-700 to-accent-900 p-6 text-white shadow-[var(--shadow-lift)] transition hover:-translate-y-0.5 sm:flex-row sm:items-center sm:p-8"
        data-testid="finder-banner"
      >
        <span
          aria-hidden
          className="absolute -right-10 -bottom-16 size-64 rounded-full bg-white/10 blur-2xl"
        />
        <span
          aria-hidden
          className="grid size-16 shrink-0 animate-[gk-float_4s_ease-in-out_infinite] place-items-center rounded-2xl bg-white/15 text-4xl"
        >
          🎒
        </span>
        <span className="relative flex-1 space-y-1">
          <span className="block font-display text-xl font-extrabold sm:text-2xl">
            {t.discover.finder.bannerTitle}
          </span>
          <span className="block max-w-2xl text-sm text-white/80">
            {t.discover.finder.bannerBody}
          </span>
        </span>
        <span className="relative inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-accent-700 transition group-hover:gap-2.5">
          {t.discover.finder.cta}
          <ArrowRightIcon className="size-4" />
        </span>
      </Link>

      <section data-reveal aria-labelledby="cats">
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
        <section data-reveal aria-labelledby="kits">
          <SectionHeading
            id="kits"
            title={t.catalog.schoolKits}
            intro={t.home.kitsIntro}
            href={'/search?type=kit' as Route}
          />
          <ProductRow>
            {kits.items.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ProductRow>
        </section>
      )}

      <div data-reveal className="grid gap-4 md:grid-cols-2">
        <Link
          href="/booklists"
          className="group relative overflow-hidden rounded-[28px] bg-gradient-to-br from-brand-500 via-brand-600 to-orange-700 p-6 text-white shadow-[var(--shadow-lift)] transition hover:-translate-y-0.5 sm:p-8"
        >
          <span
            aria-hidden
            className="absolute -top-10 -right-10 size-40 rounded-full bg-white/10"
          />
          <span
            aria-hidden
            className="absolute right-6 bottom-4 text-6xl opacity-90 transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110"
          >
            📚
          </span>
          <span className="relative block max-w-[75%] space-y-2">
            <span className="block font-display text-xl font-extrabold sm:text-2xl">
              {t.home.booklistTitle}
            </span>
            <span className="block text-sm text-white/85">{t.home.booklistBody}</span>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-bold text-ink-900">
              {t.home.booklistCta}
              <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </span>
        </Link>
        <Link
          href="/account/rewards"
          className="group relative overflow-hidden rounded-[28px] bg-gradient-to-br from-accent-500 via-accent-600 to-violet-800 p-6 text-white shadow-[var(--shadow-lift)] transition hover:-translate-y-0.5 sm:p-8"
        >
          <span
            aria-hidden
            className="absolute -top-10 -right-10 size-40 rounded-full bg-white/10"
          />
          <span
            aria-hidden
            className="absolute right-6 bottom-4 text-6xl opacity-90 transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110"
          >
            🎁
          </span>
          <span className="relative block max-w-[75%] space-y-2">
            <span className="block font-display text-xl font-extrabold sm:text-2xl">
              {t.home.referTitle}
            </span>
            <span className="block text-sm text-white/85">{t.home.referBody}</span>
            <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-bold text-ink-900">
              {t.home.referCta}
              <ArrowRightIcon className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </span>
        </Link>
      </div>

      {essentials.length > 0 && (
        <section data-reveal aria-labelledby="essentials">
          <SectionHeading
            id="essentials"
            title={t.home.popularTitle}
            intro={t.home.popularIntro}
            href={'/search?type=standard' as Route}
          />
          <ProductRow>
            {essentials.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ProductRow>
        </section>
      )}

      <section data-reveal aria-labelledby="schools">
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

      {reviews.length > 0 && (
        <section data-reveal aria-labelledby="parent-reviews" data-testid="parent-reviews">
          <SectionHeading
            id="parent-reviews"
            title={t.discover.reviews.title}
            intro={t.discover.reviews.intro}
          />
          <ul className="relative -mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:mx-0 sm:px-0">
            {reviews.map((r) => (
              <li key={r.id} className="w-[85%] shrink-0 snap-start sm:w-[22rem]">
                <figure className="flex h-full flex-col gap-3 rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50">
                  <Stars value={r.rating} />
                  {r.title && <p className="font-bold text-ink-900">{r.title}</p>}
                  <blockquote className="line-clamp-4 flex-1 text-sm text-ink-700">
                    “{r.body}”
                  </blockquote>
                  <figcaption className="flex items-center gap-3 border-t border-ink-300/40 pt-3">
                    <span
                      aria-hidden
                      className="grid size-9 place-items-center rounded-full bg-gradient-to-br from-brand-400 to-accent-500 text-sm font-bold text-white"
                    >
                      {r.authorName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="min-w-0 text-sm">
                      <span className="block font-semibold text-ink-900">{r.authorName}</span>
                      <Link
                        href={
                          (r.productType === 'kit'
                            ? `/kits/${r.productSlug}`
                            : `/p/${r.productSlug}`) as Route
                        }
                        className="block truncate text-xs text-brand-700 hover:underline"
                      >
                        {format(t.discover.reviews.on, { product: r.productName })}
                      </Link>
                    </span>
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        data-reveal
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
