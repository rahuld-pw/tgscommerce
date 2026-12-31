import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { notFound } from 'next/navigation';
import { DomainError, getKitDetail, type KitDetail, quoteKit, resolveAvailability } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { ProductRecommendations } from '@/components/catalog/recommendations';
import { KitConfigurator } from '@/components/catalog/kit-configurator';
import { ProductFacts } from '@/components/catalog/product-facts';
import { ProductGallery } from '@/components/catalog/product-gallery';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation, shopMode } from '@/server/location';
import { storage } from '@/server/services';
import { JsonLd } from '@/components/seo/json-ld';
import { breadcrumbJsonLd, metaDescription, productJsonLd } from '@/server/seo';
import { classesReady } from '@/server/classes';

export const dynamic = 'force-dynamic';

async function load(slug: string): Promise<KitDetail> {
  try {
    return await getKitDetail(db(), slug);
  } catch (e) {
    if (e instanceof DomainError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: PageProps<'/kits/[slug]'>): Promise<Metadata> {
  await classesReady();
  const k = await load((await params).slug);
  const description = metaDescription(
    k.description,
    [k.name, k.kit.school?.name, k.kit.grade != null ? gradeLabel(k.kit.grade) : null]
      .filter(Boolean)
      .join(' · '),
  );
  const image = k.images[0] ? storage().publicUrl(k.images[0].key) : undefined;
  return {
    title: k.name,
    description,
    alternates: { canonical: `/kits/${k.slug}` },
    openGraph: {
      title: k.name,
      description,
      url: `/kits/${k.slug}`,
      images: image ? [image] : undefined,
    },
  };
}

export default async function KitPage({ params }: PageProps<'/kits/[slug]'>) {
  const { slug } = await params;
  const kit = await load(slug);
  const loc = await currentLocation();
  const preferPickup = !!loc && (await shopMode()) === 'pickup';
  const availability = loc
    ? await resolveAvailability(db(), [{ skuId: kit.kit.skuId }], loc.pincode)
    : null;
  const initial = await quoteKit(db(), slug, []);
  const crumbs: [string, string][] = kit.kit.school
    ? [[kit.kit.school.name, `/schools/${kit.kit.school.slug}`]]
    : [];
  return (
    <div className="space-y-6">
      <JsonLd
        data={[
          productJsonLd({
            name: kit.name,
            slug: kit.slug,
            path: `/kits/${kit.slug}`,
            description: kit.description,
            brand: kit.brand,
            category: kit.category.name,
            imageUrls: kit.images.map((i) => storage().publicUrl(i.key)),
            skus: [
              {
                skuCode: kit.skus[0]?.skuCode ?? kit.slug,
                pricePaise: initial.pricePaise,
                offer: initial.offer,
              },
            ],
            available: availability
              ? availability.items.some(
                  (i) => i.pickupLocations.length > 0 || i.deliveryOptions.length > 0,
                )
              : null,
          }),
          breadcrumbJsonLd([...crumbs, [kit.name, `/kits/${kit.slug}`]]),
        ]}
      />
      <nav aria-label="Breadcrumb" className="text-sm text-ink-500">
        <Link href="/" className="hover:underline">
          Home
        </Link>
        {kit.kit.school && (
          <>
            {' / '}
            <Link
              href={
                `/schools/${kit.kit.school.slug}${kit.kit.grade != null ? `?grade=${kit.kit.grade}` : ''}` as Route
              }
              className="hover:underline"
            >
              {kit.kit.school.name}
            </Link>
          </>
        )}
      </nav>
      <div className="grid gap-8 md:grid-cols-[1fr_1.2fr]" data-fly-source>
        <div className="space-y-2">
          {kit.images.length > 0 && (
            <div className="mb-4">
              <ProductGallery
                productId={kit.id}
                images={kit.images.map((img) => ({
                  src: storage().publicUrl(img.key),
                  alt: img.alt,
                }))}
                emoji="🎒"
                name={kit.name}
              />
            </div>
          )}
          <h1 className="text-2xl font-bold">{kit.name}</h1>
          {kit.kit.school && (
            <p className="text-ink-700">
              {format(t.catalog.forSchool, { school: kit.kit.school.name })}
              {kit.kit.grade != null && ` · ${gradeLabel(kit.kit.grade)}`}
              {kit.kit.academicYear && ` · ${kit.kit.academicYear}`}
            </p>
          )}
          {kit.description && (
            <p className="whitespace-pre-line text-sm text-ink-700">{kit.description}</p>
          )}
          <div className="pt-2">
            <ProductFacts product={{ ...kit, grades: kit.kit.grade != null ? [] : kit.grades }} />
          </div>
        </div>
        <KitConfigurator
          preferPickup={preferPickup}
          skuId={kit.kit.skuId}
          slug={slug}
          components={kit.kit.components}
          contents={kit.kit.contents}
          initial={initial}
          initialAvailability={availability?.items[0]}
          pincode={loc?.pincode ?? null}
        />
      </div>
      <Suspense fallback={null}>
        <ProductRecommendations
          productId={kit.id}
          categoryName={kit.category.name}
          pincode={loc?.pincode ?? null}
        />
      </Suspense>
    </div>
  );
}
