import type { Metadata } from 'next';
import type { Route } from 'next';
import Link from 'next/link';
import { openState, publicStores } from '@gk/core';
import { ArrowRightIcon, NavigateIcon, PinIcon, StoreIcon } from '@/components/icons';
import { JsonLd } from '@/components/seo/json-ld';
import { directionsUrl, OpenPill } from '@/components/stores/store-bits';
import { format, t } from '@/lib/i18n';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { absoluteUrl, breadcrumbJsonLd } from '@/server/seo';

export const dynamic = 'force-dynamic';
const S = t.stores;

export async function generateMetadata(): Promise<Metadata> {
  const brand = await siteBrand();
  const description = format(S.metaDescription, { brand: brand.name });
  return {
    title: S.title,
    description,
    alternates: { canonical: '/stores' },
    openGraph: { title: S.title, description, url: '/stores' },
  };
}

/** Every store with its address, hours today and directions (D-188). */
export default async function StoresPage() {
  const stores = await publicStores(db());
  const now = new Date();
  const hours = new Map(
    stores.map((s) => [
      s.slug,
      openState(Object.fromEntries(s.hours.map((h) => [h.day, h.ranges])), now),
    ]),
  );
  const cities = [...new Set(stores.map((s) => s.city))];
  return (
    <div className="space-y-8">
      <JsonLd
        data={breadcrumbJsonLd([
          [t.nav.home, absoluteUrl('/')],
          [S.title, absoluteUrl('/stores')],
        ])}
      />
      <header className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-brand-500 via-brand-600 to-accent-700 p-6 text-white sm:p-10">
        <span
          aria-hidden
          className="absolute -top-16 -right-10 size-64 rounded-full bg-white/10 blur-2xl"
        />
        <StoreIcon className="mb-3 size-10 opacity-90" />
        <h1 className="font-display text-3xl font-extrabold sm:text-4xl">{S.title}</h1>
        <p className="mt-2 max-w-xl text-white/85">{S.intro}</p>
      </header>
      {stores.length === 0 ? <p className="text-ink-500">{S.none}</p> : null}
      {cities.map((city) => (
        <section key={city} aria-labelledby={`city-${city}`} className="space-y-3" data-reveal>
          <h2
            id={`city-${city}`}
            className="flex items-center gap-2 text-xl font-bold text-ink-900"
          >
            <PinIcon className="size-5 text-brand-600" />
            {city}
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="store-list">
            {stores
              .filter((s) => s.city === city)
              .map((s) => (
                <li
                  key={s.slug}
                  className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50 transition hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)]"
                >
                  <div className="space-y-1">
                    <Link
                      href={`/stores/${s.slug}` as Route}
                      className="text-lg font-bold text-ink-900 hover:underline"
                    >
                      {s.name}
                    </Link>
                    <p className="text-sm text-ink-500">
                      {s.addressLine}, {s.city} {s.pincode}
                    </p>
                  </div>
                  <OpenPill open={hours.get(s.slug)!} />
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Link
                      href={`/stores/${s.slug}` as Route}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-600 px-4 text-sm font-bold text-white hover:bg-brand-700"
                    >
                      {S.viewStore}
                      <ArrowRightIcon className="size-4" />
                    </Link>
                    <a
                      href={directionsUrl(s)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-ink-300 px-4 text-sm font-semibold text-ink-800 hover:bg-ink-100"
                    >
                      <NavigateIcon className="size-4" />
                      {S.directions}
                    </a>
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
