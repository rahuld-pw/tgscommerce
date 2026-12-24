import type { Metadata, Route } from 'next';
import Link from 'next/link';
import { type CartView, viewCart } from '@gk/core';
import { AlertIcon, ArrowRightIcon, CartIcon, TrashIcon } from '@/components/icons';
import { CheckoutSteps, SecureNote } from '@/components/cart/checkout-steps';
import { removeCartItemAction } from '@/app/actions/cart';
import { productHref } from '@/components/catalog/product-card';
import { CouponForm, LineControls, ShipTogetherToggle } from '@/components/cart/line-controls';
import { FulfilmentSwitch } from '@/components/cart/fulfilment-switch';
import { FreeDeliveryBar } from '@/components/cart/free-delivery-bar';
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
      <div className="mx-auto max-w-xl space-y-6">
        <CheckoutSteps current={0} />
        <section className="space-y-4 rounded-[28px] bg-white px-6 py-12 text-center shadow-card ring-1 ring-ink-300/60">
          <span className="mx-auto grid size-16 place-items-center rounded-3xl bg-gradient-to-br from-brand-100 to-accent-100 text-brand-700">
            <CartIcon className="size-7" />
          </span>
          <h1 className="font-display text-2xl font-extrabold">{t.cart.title}</h1>
          <p className="text-ink-700" data-testid="cart-empty">
            {t.cart.empty}
          </p>
          <p className="text-sm text-ink-500">{t.cart.emptyHint}</p>
          <Link
            href="/"
            className="inline-flex h-11 items-center gap-2 rounded-full bg-brand-600 px-6 font-semibold text-white shadow-sm hover:bg-brand-700"
          >
            {t.cart.continueShopping}
            <ArrowRightIcon className="size-4" />
          </Link>
        </section>
      </div>
    );
  }
  const s = storage();
  const problem = view.quote?.couponProblem;
  const count = view.lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-extrabold">{t.cart.title}</h1>
          <p className="text-sm text-ink-500">
            {count === 1 ? t.cart.itemCount.one : format(t.cart.itemCount.other, { n: count })}
          </p>
        </div>
        <CheckoutSteps current={0} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <section className="min-w-0 space-y-4">
          {!view.ready && (
            <p
              role="alert"
              className="flex items-center gap-2 rounded-2xl bg-warning/10 px-4 py-3 text-sm font-medium text-ink-900 ring-1 ring-warning/30"
            >
              <AlertIcon className="size-5 shrink-0 text-warning" />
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
                  className={`flex gap-3 rounded-3xl bg-white p-3 shadow-card ring-1 sm:gap-4 sm:p-4 ${l.problem ? 'ring-danger/40' : 'ring-ink-300/60'}`}
                  data-testid="cart-line"
                  data-sku={l.skuCode}
                >
                  <div className="relative size-20 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-ink-100 to-brand-50 sm:size-24">
                    {l.imageKey && (
                      <ProductImage src={s.publicUrl(l.imageKey)} alt="" sizes="96px" />
                    )}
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
                          className="font-semibold text-ink-900 hover:text-brand-700"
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
                          <p
                            className="font-display text-lg font-extrabold tabular-nums"
                            data-testid="line-total"
                          >
                            {formatInr(l.unitPricePaise * l.quantity)}
                          </p>
                          {l.quantity > 1 && (
                            <p className="text-ink-500">
                              {format(t.cart.each, { amount: formatInr(l.unitPricePaise) })}
                            </p>
                          )}
                          {l.offerLabel && (
                            <p className="mt-1 inline-block rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
                              {l.offerLabel}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                    {l.priceChange && (
                      <p
                        className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-medium text-warning"
                        data-testid="price-changed"
                      >
                        {format(t.cart.priceChanged, {
                          from: formatInr(l.priceChange.fromPaise),
                          to: formatInr(l.priceChange.toPaise),
                        })}
                      </p>
                    )}
                    {l.personalised && <PersonaliseForm lineId={l.id} value={l.personalisation} />}
                    {l.problem && (
                      <p
                        className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
                        data-testid="line-problem"
                      >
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
                        <button
                          type="submit"
                          className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-700 hover:bg-danger/10 hover:text-danger"
                        >
                          <TrashIcon className="size-4" />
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
          <section className="space-y-3">
            <h2 className="font-display text-lg font-extrabold">{t.cart.howItArrives}</h2>
            <FulfilmentSwitch view={view} />
            <ShipTogetherToggle checked={view.shipTogether} />
            <ShipmentList shipments={view.shipments} pickupStores={view.pickupStores} />
          </section>
        </section>
        <aside className="space-y-4 lg:sticky lg:top-24">
          <section className="space-y-4 rounded-3xl bg-white p-5 shadow-card ring-1 ring-ink-300/60">
            <h2 className="font-display text-lg font-extrabold">{t.cart.summary}</h2>
            <FreeDeliveryBar hint={view.freeDelivery} />
            <CouponForm code={view.couponCode} problem={problem ? couponMessage(problem) : null} />
            {view.quote && <PriceSummary quote={view.quote} />}
            {user ? (
              <Link
                href="/checkout"
                aria-disabled={!view.ready}
                className={`flex h-12 items-center justify-center gap-2 rounded-full px-4 font-semibold text-white shadow-sm ${view.ready ? 'bg-brand-600 hover:bg-brand-700' : 'pointer-events-none bg-ink-300'}`}
                data-testid="go-checkout"
              >
                {t.cart.checkout}
                <ArrowRightIcon className="size-4" />
              </Link>
            ) : (
              <Link
                href="/login?next=/checkout"
                className="flex h-12 items-center justify-center gap-2 rounded-full bg-brand-600 px-4 font-semibold text-white shadow-sm hover:bg-brand-700"
                data-testid="go-checkout"
              >
                {t.cart.loginToCheckout}
              </Link>
            )}
            <SecureNote />
            <Link
              href={'/bulk' as Route}
              className="block text-center text-sm font-medium text-brand-700 hover:underline"
              data-testid="bulk-link"
            >
              {t.bulk.cartLink}
            </Link>
          </section>
        </aside>
      </div>
      {view.quote && (
        <div
          className="fixed inset-x-3 bottom-20 z-30 flex items-center justify-between gap-3 rounded-2xl bg-ink-900 p-2 pl-4 text-white shadow-lg lg:hidden"
          data-testid="cart-bar"
        >
          <span>
            <span className="block text-xs text-white/70">{t.cart.total}</span>
            <span className="font-display text-lg font-extrabold tabular-nums">
              {formatInr(view.quote.totals.totalPaise)}
            </span>
          </span>
          <Link
            href={user ? '/checkout' : '/login?next=/checkout'}
            aria-disabled={user ? !view.ready : undefined}
            tabIndex={-1}
            className={`flex h-11 items-center gap-1.5 rounded-xl px-5 font-semibold ${
              !user || view.ready
                ? 'bg-brand-600 hover:bg-brand-700'
                : 'pointer-events-none bg-ink-700 text-white/60'
            }`}
          >
            {user ? t.cart.checkout : t.cart.loginToCheckout}
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
