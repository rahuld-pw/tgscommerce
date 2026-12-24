import type { Metadata } from 'next';
import { myWishlist } from '@gk/core';
import { removeWishlistItemAction, shareWishlistAction } from '@/app/actions/wishlist-reviews';
import { InlineForm } from '@/components/account/inline-form';
import { EmptyState, PageHead } from '@/components/account/page-head';
import { ProductCard } from '@/components/catalog/product-card';
import { ShareButtons } from '@/components/growth/share-buttons';
import { HeartIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import { requireUser } from '@/server/auth';
import { siteBrand } from '@/server/brand';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { absoluteUrl } from '@/server/seo';
import { storage } from '@/server/services';

const W = t.wishlist;
export const metadata: Metadata = { title: W.title, robots: { index: false } };

/** Saved items, one list per child, each shareable with family (D-181). */
export default async function WishlistPage() {
  const user = await requireUser('/account/wishlist');
  const loc = await currentLocation();
  const [groups, shop] = await Promise.all([
    myWishlist(db(), user.userId, { pincode: loc?.pincode ?? null }),
    siteBrand().then((b) => b.name),
  ]);
  const s = storage();
  return (
    <div className="space-y-6">
      <PageHead title={W.title} intro={W.intro} />
      {!groups.length && (
        <EmptyState icon={HeartIcon} text={W.empty} cta={{ href: '/', label: t.nav.home }} />
      )}
      {groups.map((g) => {
        const name = g.childName ?? W.general;
        const link = g.shareCode ? absoluteUrl(`/w/${g.shareCode}`) : null;
        return (
          <section
            key={g.childId ?? 'family'}
            className="space-y-3 rounded-3xl bg-white p-5 ring-1 ring-ink-300/50"
            data-testid="wishlist-group"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{name}</h2>
              <InlineForm
                action={shareWishlistAction.bind(null, g.childId)}
                submitLabel={link ? W.unshare : W.share}
                variant="secondary"
              >
                <input type="hidden" name="op" value={link ? 'unshare' : 'share'} />
              </InlineForm>
            </div>
            {link && (
              <div className="space-y-1">
                <ShareButtons text={format(W.shareText, { name, shop, link })} url={link} compact />
                <p className="text-xs text-ink-500">{W.shareHint}</p>
              </div>
            )}
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {g.items.map((p) => (
                <li key={p.wishlistItemId} className="space-y-2">
                  <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
                  <InlineForm
                    action={removeWishlistItemAction.bind(null, p.wishlistItemId)}
                    submitLabel={W.remove}
                    variant="secondary"
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
