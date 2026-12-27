import type { Metadata } from 'next';
import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { storePage } from '@gk/core';
import { ProductCard } from '@/components/catalog/product-card';
import {
  ChevronLeftIcon,
  ClockIcon,
  NavigateIcon,
  PhoneIcon,
  PinIcon,
  SchoolIcon,
} from '@/components/icons';
import { JsonLd } from '@/components/seo/json-ld';
import { directionsUrl, HoursTable, OpenPill, osmEmbed } from '@/components/stores/store-bits';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';
import { absoluteUrl, breadcrumbJsonLd } from '@/server/seo';
import { storage } from '@/server/services';

export const dynamic = 'force-dynamic';
const S = t.stores;
const DAY_LD = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
} as const;

export async function generateMetadata({ params }: PageProps<'/stores/[slug]'>): Promise<Metadata> {
  const page = await storePage(db(), (await params).slug, { limit: 1 });
  if (!page) notFound();
  const { store } = page;
  const description = format(S.storeDescription, { name: store.name, city: store.city });
  return {
    title: store.name,
    description,
    alternates: { canonical: `/stores/${store.slug}` },
    openGraph: { title: store.name, description, url: `/stores/${store.slug}` },
  };
}

/** One store: hours, map, directions, today's queue and what is in stock (D-188). */
export default async function StorePageView({ params }: PageProps<'/stores/[slug]'>) {
  const page = await storePage(db(), (await params).slug);
  if (!page) notFound();
  const { store, open, queueWaiting, inStock } = page;
  const map = osmEmbed(store);
  const today = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Asia/Kolkata' })
    .format(new Date())
    .toLowerCase()
    .slice(0, 3);
  const st = storage();
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: store.name,
    url: absoluteUrl(`/stores/${store.slug}`),
    telephone: store.phone ?? undefined,
    address: {
      '@type': 'PostalAddress',
      streetAddress: store.addressLine,
      addressLocality: store.city,
      addressRegion: store.state,
      postalCode: store.pincode,
      addressCountry: 'IN',
    },
    geo:
      store.lat !== null && store.lng !== null
        ? { '@type': 'GeoCoordinates', latitude: store.lat, longitude: store.lng }
        : undefined,
    openingHoursSpecification: store.hours.flatMap((h) =>
      h.ranges.map(([opens, closes]) => ({
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: DAY_LD[h.day],
        opens,
        closes,
      })),
    ),
  };
  return (
    <div className="space-y-6">
      <JsonLd data={ld} />
      <JsonLd
        data={breadcrumbJsonLd([
          [t.nav.home, absoluteUrl('/')],
          [S.title, absoluteUrl('/stores')],
          [store.name, absoluteUrl(`/stores/${store.slug}`)],
        ])}
      />
      <Link
        href="/stores"
        className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
      >
        <ChevronLeftIcon className="size-4" />
        {S.all}
      </Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="space-y-6">
          <header className="space-y-3 rounded-3xl bg-white p-6 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50">
            <h1 className="font-display text-3xl font-extrabold text-ink-900">{store.name}</h1>
            <p className="flex items-start gap-2 text-ink-700">
              <PinIcon className="mt-0.5 size-5 shrink-0 text-brand-600" />
              {store.addressLine}, {store.city}, {store.state} {store.pincode}
            </p>
            <OpenPill open={open} />
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href={directionsUrl(store)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="store-directions"
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-5 font-bold text-white shadow-sm hover:bg-brand-700"
              >
                <NavigateIcon className="size-5" />
                {S.directions}
              </a>
              {store.phone ? (
                <a
                  href={`tel:${store.phone}`}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-ink-300 px-5 font-semibold text-ink-800 hover:bg-ink-100"
                >
                  <PhoneIcon className="size-5" />
                  {S.call}
                </a>
              ) : null}
            </div>
          </header>
          {map ? (
            <figure className="overflow-hidden rounded-3xl ring-1 ring-ink-300/50">
              <iframe
                title={format(S.map, { name: store.name })}
                src={map.src}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="h-72 w-full border-0 sm:h-96"
                data-testid="store-map"
              />
              <figcaption className="bg-white px-4 py-2 text-right text-xs">
                <a
                  href={map.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-brand-700 hover:underline"
                >
                  {S.mapLink}
                </a>
              </figcaption>
            </figure>
          ) : null}
        </div>
        <aside className="space-y-4">
          <section
            className="rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50"
            data-testid="store-queue"
          >
            <h2 className="flex items-center gap-2 font-bold text-ink-900">
              <ClockIcon className="size-5 text-brand-600" />
              {S.queue}
            </h2>
            <p className="mt-2 text-2xl font-extrabold text-ink-900">
              {queueWaiting === 0 ? S.queueNone : format(S.queueSome, { n: queueWaiting })}
            </p>
          </section>
          <section className="rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50">
            <h2 className="mb-2 font-bold text-ink-900">{S.hours}</h2>
            <HoursTable store={store} today={today} />
          </section>
          {store.schools.length ? (
            <section className="rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50">
              <h2 className="mb-2 font-bold text-ink-900">{S.schools}</h2>
              <ul className="space-y-1.5">
                {store.schools.map((s) => (
                  <li key={s.slug}>
                    <Link
                      href={`/schools/${s.slug}` as Route}
                      className="flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
                    >
                      <SchoolIcon className="size-4" />
                      {s.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
      <section aria-labelledby="in-stock" className="space-y-3" data-reveal>
        <div>
          <h2 id="in-stock" className="text-xl font-bold text-ink-900">
            {S.inStock}
          </h2>
          <p className="text-sm text-ink-500">{S.inStockIntro}</p>
        </div>
        {inStock.length ? (
          <ul
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            data-testid="store-stock"
          >
            {inStock.map((p) => (
              <li key={p.id}>
                <ProductCard product={p} imageUrl={p.imageKey ? st.publicUrl(p.imageKey) : null} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-500">{S.noStock}</p>
        )}
      </section>
    </div>
  );
}
