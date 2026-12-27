import Link from 'next/link';
import { ViewTransition } from 'react';
import type { Route } from 'next';
import type { ProductCard as Card } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { AvailabilityBadge } from './availability-badge';
import { Price } from './price';
import { ProductImage } from './product-image';
import { QuickAdd } from '@/components/cart/quick-add';
import { QuickView } from './quick-view';

export function productHref(p: { slug: string; type: 'standard' | 'kit' }): Route {
  return (p.type === 'kit' ? `/kits/${p.slug}` : `/p/${p.slug}`) as Route;
}

/** Placeholder picture when a product has no photo, guessed from its category name. */
const PLACEHOLDERS: Array<[RegExp, string]> = [
  [/note ?book|diar/i, '📓'],
  [/writ|draw|pen|pencil|colou?r|art/i, '✏️'],
  [/geometry|math|instrument/i, '📐'],
  [/uniform|dress|shirt|sock|shoe/i, '👕'],
  [/bag|accessor|bottle|lunch/i, '🎒'],
  [/atlas|reference|map/i, '🗺️'],
  [/book|text/i, '📘'],
];

export function placeholderEmoji(p: {
  type: 'standard' | 'kit';
  categoryName: string;
  name: string;
}) {
  if (p.type === 'kit') return '🎒';
  for (const text of [p.name, p.categoryName])
    for (const [re, emoji] of PLACEHOLDERS) if (re.test(text)) return emoji;
  return '📦';
}

export function ProductCard({ product, imageUrl }: { product: Card; imageUrl: string | null }) {
  const shelf = product.offer?.pricePaise ?? product.pricePaise;
  const off =
    product.mrpPaise > shelf
      ? Math.round(((product.mrpPaise - shelf) / product.mrpPaise) * 100)
      : 0;
  return (
    <article
      className="group relative flex h-full flex-col rounded-2xl border border-ink-300/70 bg-white p-2.5 shadow-[var(--shadow-card)] transition duration-200 hover:-translate-y-1 hover:border-brand-300 hover:shadow-[var(--shadow-lift)]"
      data-testid="product-card"
      data-fly-source
    >
      <Link
        href={productHref(product)}
        className="flex flex-1 flex-col gap-2 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
      >
        <ViewTransition name={`product-${product.id}`} share="morph" default="none">
          <div
            data-fly-image
            className={`relative flex aspect-square items-center justify-center overflow-hidden rounded-xl ${product.type === 'kit' ? 'bg-gradient-to-br from-brand-50 via-brand-100 to-brand-200' : 'bg-gradient-to-br from-accent-50 via-white to-accent-100'}`}
          >
            {product.ownBrand && (
              <span className="absolute top-2 left-2 z-10 rounded-full bg-gradient-to-r from-brand-700 to-indigo-600 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase shadow-sm">
                {t.growth.ownBrand}
              </span>
            )}
            {off >= 5 && (
              <span
                className="absolute bottom-2 left-2 z-10 rounded-full bg-success px-2 py-0.5 text-[11px] font-bold text-white shadow-sm"
                aria-hidden
              >
                −{off}%
              </span>
            )}
            {imageUrl ? (
              <ProductImage
                src={imageUrl}
                alt=""
                sizes="(min-width: 1024px) 240px, (min-width: 640px) 33vw, 50vw"
              />
            ) : (
              <span
                aria-hidden
                className="text-5xl drop-shadow-md transition-transform duration-300 group-hover:scale-115 group-hover:-rotate-6"
              >
                {placeholderEmoji(product)}
              </span>
            )}
          </div>
        </ViewTransition>
        <div className="space-y-1 px-1.5 pt-1">
          <p className="text-[11px] font-semibold tracking-wide text-brand-700 uppercase">
            {product.categoryName}
          </p>
          <h3 className="line-clamp-2 font-sans text-sm leading-snug font-semibold text-ink-900">
            {product.name}
          </h3>
        </div>
        <div className="mt-auto space-y-1 px-1.5 pb-1">
          <Price
            pricePaise={product.pricePaise}
            mrpPaise={product.mrpPaise}
            offer={product.offer}
          />
          {product.variantCount > 1 && (
            <p className="text-xs text-ink-500">
              {format(t.catalog.variants, { n: product.variantCount })}
            </p>
          )}
          <AvailabilityBadge badge={product.badge} />
        </div>
      </Link>
      {product.type === 'standard' && (
        <div className="absolute top-4 right-4 z-10">
          <QuickView slug={product.slug} name={product.name} emoji={placeholderEmoji(product)} />
        </div>
      )}
      <div className="mt-2 px-1">
        {product.quickAddSkuId ? (
          <QuickAdd skuId={product.quickAddSkuId} name={product.name} />
        ) : (
          <Link
            href={productHref(product)}
            aria-label={format(t.catalog.chooseOptionsLabel, { name: product.name })}
            className="inline-flex h-9 w-full items-center justify-center rounded-xl bg-ink-100 text-sm font-semibold text-ink-900 transition hover:bg-ink-900 hover:text-white"
            data-testid="choose-options"
          >
            {product.type === 'kit' ? t.catalog.viewKit : t.catalog.chooseOptions}
          </Link>
        )}
      </div>
    </article>
  );
}
