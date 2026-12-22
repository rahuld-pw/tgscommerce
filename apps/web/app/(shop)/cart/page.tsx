import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { type CartView, viewCart } from '@gk/core';
import { Card } from '@gk/ui';
import { removeCartItemAction } from '@/app/actions/cart';
import { productHref } from '@/components/catalog/product-card';
import { CouponForm, LineControls, ShipTogetherToggle } from '@/components/cart/line-controls';
import { FulfilmentSwitch } from '@/components/cart/fulfilment-switch';
import { PriceSummary, ShipmentList } from '@/components/cart/summary';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { couponMessage } from '@/lib/pricing-format';
import { currentUser } from '@/server/auth';
import { cartOwner } from '@/server/cart';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';
import { storage } from '@/server/services';
import { ProductImage } from '@/components/catalog/product-image';
import { CheckoutAddons } from '@/components/growth/checkout-addons';
import { PersonaliseForm } from '@/components/growth/personalise-form';

export const metadata: Metadata = { title: 'Cart', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function CartPage() {
  const [owner, loc, user] = await Promise.all([cartOwner(), currentLocation(), currentUser()]);
  const view: CartView | null = owner
    ? await viewCart(db(), owner, { pincode: loc?.pincode ?? null, userId: user?.userId ?? null })
    : null;

  if (!view || view.lines.length === 0) {
    return (
      <Card className="mx-auto max-w-xl space-y-3 text-center">
        <h1 className="text-xl font-semibold">{t.cart.title}</h1>
        <p className="text-ink-700" data-testid="cart-empty">
          {t.cart.empty}
        </p>
        <Link href="/" className="font-medium text-brand-700 underline">
          {t.cart.continueShopping}
        </Link>
      </Card>
    );
  }
  const s = storage();
  const problem = view.quote?.couponProblem;
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t.cart.title}</h1>
        {!view.ready && (
          <p role="alert" className="rounded-md bg-warning/10 p-3 text-sm text-ink-900">
            {t.cart.fixProblems}
          </p>
        )}
        <ul className="space-y-3" data-testid="cart-lines">
          {view.lines.map((l) => {
            const pickups = new Map<string, string>();
            for (const p of l.availability?.pickupLocations ?? [])
              pickups.set(
                `pickup:${p.locationId}`,
                format(t.cart.pickupAt, { name: p.schoolName ?? p.name }),
              );
            if (l.pickupLocationId && !pickups.has(`pickup:${l.pickupLocationId}`))
              pickups.set(
                `pickup:${l.pickupLocationId}`,
                format(t.cart.pickupAt, { name: t.cart.chooseStore }),
              );
            const ownDelivery =
              l.availability?.deliveryOptions.some((d) => d.mode === 'own_delivery') ?? false;
            return (
              <li
                key={l.id}
                className="flex gap-3 rounded-lg border border-ink-300 bg-white p-3"
                data-testid="cart-line"
                data-sku={l.skuCode}
              >
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-md bg-ink-100">
                  {l.imageKey && <ProductImage src={s.publicUrl(l.imageKey)} alt="" sizes="80px" />}
                </div>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <Link
                        href={
                          productHref({
                            slug: l.productSlug,
                            type: l.isKit ? 'kit' : 'standard',
                          }) as Route
                        }
                        className="font-medium hover:underline"
                      >
                        {l.productName}
                      </Link>
                      {l.title && l.title !== 'Standard' && (
                        <p className="text-sm text-ink-500">{l.title}</p>
                      )}
                      {l.deselectedComponentIds.length > 0 && (
                        <p className="text-xs text-ink-500">
                          {format(t.cart.itemsRemoved, { n: l.deselectedComponentIds.length })}
                        </p>
                      )}
                    </div>
                    {l.unitPricePaise != null && (
                      <div className="text-right text-sm">
                        <p className="font-semibold" data-testid="line-total">
                          {formatInr(l.unitPricePaise * l.quantity)}
                        </p>
                        {l.quantity > 1 && (
                          <p className="text-ink-500">
                            {format(t.cart.each, { amount: formatInr(l.unitPricePaise) })}
                          </p>
                        )}
                        {l.offerLabel && <p className="text-success">{l.offerLabel}</p>}
                      </div>
                    )}
                  </div>
                  {l.priceChange && (
                    <p className="text-sm text-warning" data-testid="price-changed">
                      {format(t.cart.priceChanged, {
                        from: formatInr(l.priceChange.fromPaise),
                        to: formatInr(l.priceChange.toPaise),
                      })}
                    </p>
                  )}
                  {l.personalised && <PersonaliseForm lineId={l.id} value={l.personalisation} />}
                  {l.problem && (
                    <p className="text-sm font-medium text-danger" data-testid="line-problem">
                      {t.cart.problems[l.problem]}
                      {l.problem === 'out_of_stock' && l.maxQuantity
                        ? ` · ${format(t.cart.onlyLeft, { n: l.maxQuantity })}`
                        : ''}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <LineControls
                      itemId={l.id}
                      quantity={l.quantity}
                      max={l.maxQuantity ?? 99}
                      fulfilment={
                        l.fulfilment === 'pickup' ? `pickup:${l.pickupLocationId}` : 'delivery'
                      }
                      pickupOptions={[...pickups].map(([value, label]) => ({ value, label }))}
                      openBox={l.openBox === true}
                      showOpenBox={l.fulfilment === 'delivery' && ownDelivery}
                    />
                    <form action={removeCartItemAction}>
                      <input type="hidden" name="itemId" value={l.id} />
                      <button type="submit" className="text-sm text-ink-700 underline">
                        {t.cart.remove}
                      </button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <CheckoutAddons
          inCart={view.lines.map((l) => l.productSlug)}
          pincode={loc?.pincode ?? null}
        />
        <FulfilmentSwitch view={view} />
        <ShipTogetherToggle checked={view.shipTogether} />
        <ShipmentList shipments={view.shipments} pickupStores={view.pickupStores} />
      </section>
      <aside className="space-y-4">
        <Card className="space-y-4">
          <h2 className="font-semibold">{t.cart.summary}</h2>
          <CouponForm code={view.couponCode} problem={problem ? couponMessage(problem) : null} />
          {view.quote && <PriceSummary quote={view.quote} />}
          {user ? (
            <Link
              href="/checkout"
              aria-disabled={!view.ready}
              className={`block rounded-md px-4 py-3 text-center font-medium text-white ${view.ready ? 'bg-brand-600 hover:bg-brand-700' : 'pointer-events-none bg-ink-300'}`}
              data-testid="go-checkout"
            >
              {t.cart.checkout}
            </Link>
          ) : (
            <Link
              href="/login?next=/checkout"
              className="block rounded-md bg-brand-600 px-4 py-3 text-center font-medium text-white"
              data-testid="go-checkout"
            >
              {t.cart.loginToCheckout}
            </Link>
          )}
        </Card>
      </aside>
    </div>
  );
}
