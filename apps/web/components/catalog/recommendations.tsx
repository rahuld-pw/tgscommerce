import { unstable_rethrow } from 'next/navigation';
import { productRecommendations, type ProductCard as Card } from '@gk/core';
import { logger } from '@gk/logger';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';
import { storage } from '@/server/services';
import { ProductCard } from './product-card';

/**
 * "Frequently bought together", "Related products" and "Similar products" under a product
 * (D-109). Streamed in after the main product content; a failure only hides the rows.
 */
export async function ProductRecommendations({
  productId,
  categoryName,
  pincode,
}: {
  productId: string;
  categoryName: string;
  pincode: string | null;
}) {
  let rec;
  try {
    rec = await productRecommendations(db(), productId, { pincode });
  } catch (err) {
    unstable_rethrow(err);
    logger.warn({ err, productId }, 'product recommendations failed');
    return null;
  }
  return (
    <>
      <Rail
        id="frequently-bought"
        title={t.catalog.frequentlyBought}
        hint={t.catalog.frequentlyBoughtHint}
        items={rec.crossSell}
      />
      <Rail
        id="related-products"
        title={t.catalog.relatedProducts}
        hint={t.catalog.relatedHint}
        items={rec.related}
      />
      <Rail
        id="similar-products"
        title={t.catalog.similarProducts}
        hint={format(t.catalog.similarHint, { category: categoryName })}
        items={rec.similar}
      />
    </>
  );
}

function Rail({
  id,
  title,
  hint,
  items,
}: {
  id: string;
  title: string;
  hint: string;
  items: Card[];
}) {
  if (items.length === 0) return null;
  const s = storage();
  return (
    <section aria-labelledby={`${id}-title`} data-testid={id} className="min-w-0 space-y-3">
      <div>
        <h2 id={`${id}-title`} className="text-xl font-bold text-ink-900">
          {title}
        </h2>
        <p className="text-sm text-ink-500">{hint}</p>
      </div>
      <ul className="relative -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 sm:grid sm:grid-cols-3 sm:overflow-visible lg:grid-cols-4">
        {items.map((p) => (
          <li key={p.id} className="w-[44%] shrink-0 snap-start sm:w-auto">
            <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
          </li>
        ))}
      </ul>
    </section>
  );
}
