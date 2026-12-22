import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound, redirect } from 'next/navigation';
import { DomainError, getProductDetail, type ProductDetail, resolveAvailability } from '@gk/core';
import { VariantPicker } from '@/components/catalog/variant-picker';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { storage } from '@/server/services';
import { ProductImage } from '@/components/catalog/product-image';
import { placeholderEmoji } from '@/components/catalog/product-card';
import { ProductRecommendations } from '@/components/catalog/recommendations';
import { ProductFacts } from '@/components/catalog/product-facts';
import { JsonLd } from '@/components/seo/json-ld';
import { breadcrumbJsonLd, metaDescription, productJsonLd } from '@/server/seo';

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
  const p = await load((await params).slug);
  const description = metaDescription(p.description, `${p.name} · ${p.category.name}`);
  const image = p.images[0] ? storage().publicUrl(p.images[0].key) : undefined;
  return {
    title: p.name,
    description,
    alternates: { canonical: `/p/${p.slug}` },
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
  const bySku = Object.fromEntries((availability?.items ?? []).map((i) => [i.skuId, i]));
  const s = storage();
  const available = availability
    ? availability.items.some((i) => i.pickupLocations.length > 0 || i.deliveryOptions.length > 0)
    : null;
  return (
    <div className="space-y-8">
      <JsonLd
        data={[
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
          }),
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
      <div className="grid gap-8 md:grid-cols-2">
        <div className="space-y-2">
          <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-3xl bg-gradient-to-br from-accent-50 via-white to-brand-100 ring-1 ring-ink-300/60">
            {product.images[0] ? (
              <ProductImage
                src={s.publicUrl(product.images[0].key)}
                alt={product.images[0].alt || product.name}
                sizes="(min-width: 768px) 50vw, 100vw"
                priority
              />
            ) : (
              <span aria-hidden className="text-8xl drop-shadow-sm">
                {placeholderEmoji({
                  type: 'standard',
                  name: product.name,
                  categoryName: product.category.name,
                })}
              </span>
            )}
          </div>
          {product.images.length > 1 && (
            <ul className="flex gap-2">
              {product.images.slice(1, 5).map((img) => (
                <li
                  key={img.key}
                  className="relative h-16 w-16 overflow-hidden rounded-md bg-ink-100"
                >
                  <ProductImage src={s.publicUrl(img.key)} alt={img.alt} sizes="64px" />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-4">
          <h1 className="text-2xl font-bold">{product.name}</h1>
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
          <VariantPicker
            preferPickup={preferPickup}
            skus={product.skus}
            optionAxes={product.optionAxes}
            availability={bySku}
            pincode={loc?.pincode ?? null}
            initialSkuId={product.skus.find((x) => x.skuCode === skuCode)?.id}
          />
        </div>
      </div>
      <section className="grid gap-6 md:grid-cols-2">
        <div>
          <h2 className="mb-2 font-semibold">{t.catalog.description}</h2>
          <p className="whitespace-pre-line text-ink-700">{product.description}</p>
        </div>
        <div>
          <h2 className="mb-2 font-semibold">{t.catalog.details}</h2>
          <ProductFacts product={product} />
        </div>
      </section>
      <Suspense fallback={null}>
        <ProductRecommendations
          productId={product.id}
          categoryName={product.category.name}
          pincode={loc?.pincode ?? null}
        />
      </Suspense>
    </div>
  );
}
