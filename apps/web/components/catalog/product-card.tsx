import Link from 'next/link';
import type { Route } from 'next';
import type { ProductCard as Card } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { AvailabilityBadge } from './availability-badge';
import { Price } from './price';
import { ProductImage } from './product-image';

export function productHref(p: { slug: string; type: 'standard' | 'kit' }): Route {
  return (p.type === 'kit' ? `/kits/${p.slug}` : `/p/${p.slug}`) as Route;
}

export function ProductCard({ product, imageUrl }: { product: Card; imageUrl: string | null }) {
  return (
    <article
      className="flex h-full flex-col rounded-lg border border-ink-300 bg-white p-3 shadow-sm"
      data-testid="product-card"
    >
      <Link
        href={productHref(product)}
        className="flex flex-1 flex-col gap-2 focus-visible:outline-2 focus-visible:outline-brand-600"
      >
        <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-md bg-ink-100">
          {imageUrl ? (
            <ProductImage
              src={imageUrl}
              alt=""
              sizes="(min-width: 1024px) 240px, (min-width: 640px) 33vw, 50vw"
            />
          ) : (
            <span aria-hidden className="text-3xl text-ink-300">
              {product.type === 'kit' ? '🎒' : '📘'}
            </span>
          )}
        </div>
        <p className="text-xs text-ink-500">{product.categoryName}</p>
        <h3 className="line-clamp-2 text-sm font-medium text-ink-900">{product.name}</h3>
        <div className="mt-auto space-y-1">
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
    </article>
  );
}
