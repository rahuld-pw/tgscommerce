import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { isLinkPreview, openSharedWishlist } from '@gk/core';
import { ProductCard } from '@/components/catalog/product-card';
import { format, t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';

const W = t.wishlist;
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: W.title, robots: { index: false, follow: false } };

/** A wishlist shared with family (D-181): items and prices, never the owner's details. */
export default async function SharedWishlistPage({ params }: PageProps<'/w/[code]'>) {
  const { code } = await params;
  const [loc, h] = await Promise.all([currentLocation(), headers()]);
  const list = await openSharedWishlist(db(), code, {
    pincode: loc?.pincode ?? null,
    preview: isLinkPreview(h.get('user-agent')),
  });
  const s = storage();
  if (!list) return <p className="py-10 text-center text-ink-600">{W.sharedGone}</p>;
  return (
    <div className="space-y-5 py-4" data-testid="shared-wishlist">
      <div>
        <h1 className="text-2xl font-bold">
          {list.childName
            ? format(W.sharedTitleChild, { owner: list.ownerName, child: list.childName })
            : format(W.sharedTitle, { owner: list.ownerName })}
        </h1>
        <p className="mt-1 text-ink-600">{W.sharedIntro}</p>
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {list.items.map((p) => (
          <li key={p.id}>
            <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
          </li>
        ))}
      </ul>
    </div>
  );
}
