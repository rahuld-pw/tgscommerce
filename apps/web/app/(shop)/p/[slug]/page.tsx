import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import { FlameIcon, ReturnIcon, ShieldIcon, StoreIcon, TruckIcon } from '@/components/icons';
import { ProductGallery } from '@/components/catalog/product-gallery';
import { StickyBuyBar } from '@/components/catalog/sticky-buy-bar';
import { CompareButton, TrackView } from '@/components/catalog/shelf';
import { RecentlyViewed } from '@/components/catalog/recently-viewed';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import {
  DomainError,
  getProductDetail,
  listChildren,
  recentOrderCount,
  SOCIAL_PROOF_MIN,
  type ProductDetail,
  resolveAvailability,
  sizeSuggestions,
  watchingSkus,
  wishlistsWith,
} from '@gk/core';
import { ProductReviews } from '@/components/reviews/product-reviews';
import { RatingLine } from '@/components/reviews/stars';
import { WishlistButton } from '@/components/wishlist/wishlist-button';
import { currentUser } from '@/server/auth';
import { VariantPicker } from '@/components/catalog/variant-picker';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { storage } from '@/server/services';
import { placeholderEmoji } from '@/components/catalog/product-card';
import { ProductRecommendations } from '@/components/catalog/recommendations';
import { ProductFacts } from '@/components/catalog/product-facts';
import { JsonLd } from '@/components/seo/json-ld';
import { breadcrumbJsonLd, metaDescription, productJsonLd } from '@/server/seo';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

async function load(slug: string): Promise<ProductDetail> {
  try {
    return await getProductDetail(db(), slug);
  } catch (e) {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: PageProps<'/p/[slug]'>): Promise<Metadata> {
  await classesReady();
  const p = await load((await params).slug);
  const description = metaDescription(p.description, `${p.name} · ${p.category.name}`);
  const image = p.images[0] ? storage().publicUrl(p.images[0].key) : undefined;
  return {
    title: p.name,
    description,
    alternates: { canonical: `/p/${p.slug}` },
    // D-204: kit-only items are not sold here, so search engines should index the kits instead.
    ...(p.kitOnly ? { robots: { index: false } } : {}),
    openGraph: {
      title: p.name,
      description,
      url: `/p/${p.slug}`,
      images: image ? [{ url: image, alt: p.images[0]?.alt || p.name }] : undefined,
    },
  };
}

export default async function ProductPage({ params, searchParams }: PageProps<'/p/[slug]'>) {
  const { slug } = await params;
  const product = await load(slug);
  if (product.type === 'kit') redirect(`/kits/${slug}` as Route);
  const sp = await searchParams;
  const skuCode = typeof sp.sku === 'string' ? sp.sku.toUpperCase() : undefined;
  const loc = await currentLocation();
  const preferPickup = !!loc && (await shopMode()) === 'pickup';
  const availability = loc
    ? await resolveAvailability(
        db(),
        product.skus.map((s) => ({ skuId: s.id })),
        loc.pincode,
      )
    : null;
  // Back-in-stock alerts (D-168) for sold-out sizes.
  const user = await currentUser();
  const alerts = {
    signedIn: !!user,
    watching: user
      ? await watchingSkus(
          db(),
          user.userId,
          product.skus.map((s) => s.id),
        )
      : [],
    next: `/p/${slug}`,
  };
  const [sizeHints, savedFor, kids] = user
    ? await Promise.all([
        sizeSuggestions(db(), user.userId, product.id),
        wishlistsWith(db(), user.userId, product.id),
        listChildren(db(), user.userId),
      ])
    : [[], [], []];
  const bySku = Object.fromEntries((availability?.items ?? []).map((i) => [i.skuId, i]));
  const s = storage();
  const emoji = placeholderEmoji({
    type: 'standard',
    name: product.name,
    categoryName: product.category.name,
  });
  const recentOrders = await recentOrderCount(db(), product.id);
  const available = availability
    ? availability.items.some((i) => i.pickupLocations.length > 0 || i.deliveryOptions.length > 0)
    : null;
  return (
    <div className="space-y-8">
      <JsonLd
        data={[
          ...(product.kitOnly
            ? []
            : [
                productJsonLd({
                  name: product.name,
                  slug: product.slug,
                  path: `/p/${product.slug}`,
                  description: product.description,
                  brand: product.brand,
                  isbn: product.isbn,
                  author: product.author,
                  category: product.category.name,
                  imageUrls: product.images.map((i) => s.publicUrl(i.key)),
                  skus: product.skus,
                  available,
                  rating: product.rating,
                }),
              ]),
          breadcrumbJsonLd([
            [product.category.name, `/c/${product.category.slug}`],
            [product.name, `/p/${product.slug}`],
          ]),
        ]}
      />
      <nav aria-label="Breadcrumb" className="text-sm text-ink-500">
        <Link href="/" className="hover:underline">
          Home
        </Link>
        {' / '}
        <Link href={`/c/${product.category.slug}` as Route} className="hover:underline">
          {product.category.name}
        </Link>
      </nav>
      {!product.kitOnly && <TrackView id={product.id} slug={product.slug} name={product.name} />}
      <div className="grid gap-8 md:grid-cols-2" data-fly-source>
        <ProductGallery
          productId={product.id}
          images={product.images.map((img) => ({ src: s.publicUrl(img.key), alt: img.alt }))}
          emoji={emoji}
          name={product.name}
        />
        <div className="h-fit space-y-4 rounded-3xl bg-white p-5 shadow-[var(--shadow-card)] ring-1 ring-ink-300/50 sm:p-6 md:sticky md:top-36">
          <Link
            href={`/c/${product.category.slug}` as Route}
            className="text-xs font-bold tracking-wide text-brand-700 uppercase hover:underline"
          >
            {product.category.name}
          </Link>
          <h1 className="font-display text-2xl leading-tight font-extrabold text-ink-900 sm:text-3xl">
            {product.name}
          </h1>
          {recentOrders >= SOCIAL_PROOF_MIN && (
            <p
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-700 ring-1 ring-rose-100"
              data-testid="social-proof"
            >
              <FlameIcon className="size-4" />
              {format(t.discover.proof.week, { n: recentOrders })}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <RatingLine rating={product.rating} />
            <div className={product.kitOnly ? 'hidden' : 'flex items-center gap-2'}>
              <CompareButton id={product.id} slug={product.slug} name={product.name} />
              <WishlistButton
                productId={product.id}
                slug={product.slug}
                signedIn={!!user}
                savedFor={savedFor}
                childOptions={kids.map((k) => ({ id: k.id, name: k.name }))}
              />
            </div>
          </div>
          {product.schools.length > 0 && (
            <p className="text-sm text-ink-500">
              {t.catalog.schools}:{' '}
              {product.schools.map((sc, i) => (
                <span key={sc.id}>
                  {i > 0 && ', '}
                  <Link
                    href={`/schools/${sc.slug}` as Route}
                    className="text-brand-700 hover:underline"
                  >
                    {sc.name}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {product.kitOnly ? (
            <KitOnlyBox kits={product.inKits} />
          ) : (
            <VariantPicker
              preferPickup={preferPickup}
              skus={product.skus}
              optionAxes={product.optionAxes}
              availability={bySku}
              pincode={loc?.pincode ?? null}
              initialSkuId={product.skus.find((x) => x.skuCode === skuCode)?.id}
              alerts={alerts}
              sizeHints={sizeHints}
            />
          )}
          <ul className="grid grid-cols-2 gap-2 border-t border-ink-300/50 pt-4 text-xs text-ink-700">
            {[
              [StoreIcon, t.home.trustPickup, t.home.trustPickupHint],
              [TruckIcon, t.home.trustDelivery, t.home.trustDeliveryHint],
              [ReturnIcon, t.home.trustReturns, t.home.trustReturnsHint],
              [ShieldIcon, t.catalog.gstInvoice, t.catalog.gstInvoiceHint],
            ].map(([I, title, hint]) => {
              const Icon = I as typeof StoreIcon;
              return (
                <li
                  key={title as string}
                  className="flex items-start gap-2 rounded-xl bg-canvas p-2.5"
                >
                  <Icon className="mt-0.5 size-4 shrink-0 text-brand-600" />
                  <span>
                    <span className="block font-semibold text-ink-900">{title as string}</span>
                    {hint as string}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl bg-white p-5 ring-1 ring-ink-300/50 sm:p-6">
          <h2 className="mb-2 text-lg font-bold">{t.catalog.description}</h2>
          <p className="whitespace-pre-line text-ink-700">{product.description}</p>
        </div>
        <div className="rounded-3xl bg-white p-5 ring-1 ring-ink-300/50 sm:p-6">
          <h2 className="mb-2 text-lg font-bold">{t.catalog.details}</h2>
          <ProductFacts product={product} />
        </div>
      </section>
      <Suspense fallback={null}>
        <ProductReviews
          productId={product.id}
          slug={product.slug}
          userId={user?.userId ?? null}
          sort={typeof sp.rsort === 'string' ? sp.rsort : undefined}
          page={typeof sp.rpage === 'string' ? Math.max(1, Number(sp.rpage) || 1) : undefined}
        />
      </Suspense>
      {!product.kitOnly && (
        <StickyBuyBar
          name={product.name}
          emoji={emoji}
          imageUrl={product.images[0] ? s.publicUrl(product.images[0].key) : null}
          pricePaise={Math.min(...product.skus.map((x) => x.offer?.pricePaise ?? x.pricePaise))}
          mrpPaise={Math.max(...product.skus.map((x) => x.mrpPaise))}
        />
      )}
      <Suspense fallback={null}>
        <ProductRecommendations
          productId={product.id}
          categoryName={product.category.name}
          pincode={loc?.pincode ?? null}
        />
      </Suspense>
      <RecentlyViewed exclude={product.id} />
    </div>
  );
}

/** D-204: a kit-only item has no buy box; it points to the kits that hold it. */
function KitOnlyBox({ kits }: { kits: { name: string; slug: string }[] }) {
  return (
    <div
      className="space-y-2 rounded-2xl bg-brand-50 p-4 ring-1 ring-brand-100"
      data-testid="kit-only"
    >
      <p className="font-semibold text-ink-900">{t.catalog.kitOnly.title}</p>
      <p className="text-sm text-ink-700">
        {kits.length ? t.catalog.kitOnly.hint : t.catalog.kitOnly.none}
      </p>
      {kits.length > 0 && (
        <ul className="space-y-1">
          {kits.map((k) => (
            <li key={k.slug}>
              <Link
                href={`/kits/${k.slug}` as Route}
                className="font-semibold text-brand-700 hover:underline"
              >
                {k.name} →
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
