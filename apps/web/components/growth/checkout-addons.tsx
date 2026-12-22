import { checkoutAddonIds, listProducts } from '@gk/core';
import { ProductCard } from '@/components/catalog/product-card';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { storage } from '@/server/services';

const A = t.growth.addons;

/**
 * Kit add-ons at checkout (D-130): covering, labels, bags and other extras admins flag as
 * add-ons. Cards come from listProducts so prices and quick add stay server-owned.
 */
export async function CheckoutAddons({
  inCart,
  pincode,
}: {
  inCart: string[];
  pincode: string | null;
}) {
  const ids = await checkoutAddonIds(db(), inCart, 4);
  if (!ids.length) return null;
  const { items } = await listProducts(db(), { ids, pageSize: 4 }, { pincode });
  if (!items.length) return null;
  const s = storage();
  return (
    <section
      aria-labelledby="addons-title"
      className="space-y-3 rounded-3xl bg-gradient-to-br from-amber-50 via-white to-brand-50 p-4 ring-1 ring-amber-200/70"
      data-testid="checkout-addons"
    >
      <div>
        <h2 id="addons-title" className="font-semibold">
          {A.title}
        </h2>
        <p className="text-sm text-ink-500">{A.hint}</p>
      </div>
      <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 sm:grid sm:grid-cols-4 sm:overflow-visible">
        {items.map((p) => (
          <li key={p.id} className="w-[44%] shrink-0 snap-start sm:w-auto">
            <ProductCard product={p} imageUrl={p.imageKey ? s.publicUrl(p.imageKey) : null} />
          </li>
        ))}
      </ul>
    </section>
  );
}
