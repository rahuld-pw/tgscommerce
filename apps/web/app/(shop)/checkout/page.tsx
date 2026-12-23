import { randomUUID } from 'node:crypto';
import type { Metadata, Route } from 'next';
import Link from 'next/link';
import {
  isBool,
  isNonNegativeInt,
  listAddresses,
  readSetting,
  reservationTtlMinutes,
  viewCart,
} from '@gk/core';
import { CheckoutSteps, SecureNote } from '@/components/cart/checkout-steps';
import { BoxIcon, CheckIcon, ClockIcon, PinIcon, PlusIcon, StoreIcon } from '@/components/icons';
import { AddressForm, PlaceOrderForm } from '@/components/cart/checkout-forms';
import { FulfilmentSwitch } from '@/components/cart/fulfilment-switch';
import { PriceSummary, ShipmentList } from '@/components/cart/summary';
import { formatInr } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';
import { couponMessage } from '@/lib/pricing-format';
import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { currentLocation } from '@/server/location';

export const metadata: Metadata = { title: 'Checkout', robots: { index: false } };
export const dynamic = 'force-dynamic';

export default async function CheckoutPage({ searchParams }: PageProps<'/checkout'>) {
  const user = await requireUser('/checkout');
  const sp = await searchParams;
  const chosen = typeof sp.address === 'string' ? sp.address : null;
  const [addresses, loc] = await Promise.all([listAddresses(db(), user.userId), currentLocation()]);
  const preview = await viewCart(db(), { userId: user.userId }, { userId: user.userId });
  if (preview.lines.length === 0) {
    return (
      <section className="mx-auto max-w-xl space-y-3 rounded-[28px] bg-white px-6 py-10 text-center shadow-card ring-1 ring-ink-300/60">
        <p className="text-ink-700">{t.cart.empty}</p>
        <Link
          href="/"
          className="inline-flex h-11 items-center rounded-full bg-brand-600 px-6 font-semibold text-white"
        >
          {t.cart.continueShopping}
        </Link>
      </section>
    );
  }
  const needsAddress = preview.lines.some((l) => l.fulfilment === 'delivery');
  const address = needsAddress
    ? (addresses.find((a) => a.id === chosen) ?? addresses[0] ?? null)
    : null;
  // Price and plan for where it is going: the address pincode, else the shopper's location.
  const pincode = address?.pincode ?? loc?.pincode ?? preview.pincode;
  const view = await viewCart(db(), { userId: user.userId }, { pincode, userId: user.userId });
  const [codEnabled, payAtStore, payAtStoreMax, ttl] = await Promise.all([
    readSetting(db(), 'cod_enabled', false, isBool),
    readSetting(db(), 'pay_at_store_enabled', false, isBool),
    readSetting(db(), 'pay_at_store_max_paise', 500_000, isNonNegativeInt),
    reservationTtlMinutes(db()),
  ]);
  const total = view.quote?.totals.totalPaise ?? 0;
  // Back-orders are paid online only (D-160).
  const backorder = view.shipments.some((s) => s.backorder);
  const problem = view.quote?.couponProblem;
  const ready = view.ready && !!view.quote && !problem && (!needsAddress || !!address);

  const card = 'rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-300/60 sm:p-5';
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-3xl font-extrabold">{t.checkout.title}</h1>
        <CheckoutSteps current={1} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <div className="min-w-0 space-y-5">
          {needsAddress ? (
            <section className={`space-y-3 ${card}`} aria-labelledby="addr">
              <h2 id="addr" className="flex items-center gap-2 font-display text-lg font-extrabold">
                <SectionIcon>
                  <PinIcon className="size-4" />
                </SectionIcon>
                {t.checkout.address}
              </h2>
              {addresses.length > 0 ? (
                <ul className="grid gap-2 sm:grid-cols-2" data-testid="addresses">
                  {addresses.map((a) => {
                    const on = a.id === address?.id;
                    return (
                      <li key={a.id}>
                        <Link
                          href={`/checkout?address=${a.id}` as Route}
                          aria-current={on ? 'true' : undefined}
                          className={`relative block h-full rounded-2xl border p-3 pr-10 text-sm transition ${
                            on
                              ? 'border-brand-600 bg-brand-50/70 ring-1 ring-brand-600'
                              : 'border-ink-300/80 hover:border-brand-300'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`absolute top-3 right-3 grid size-5 place-items-center rounded-full ${
                              on ? 'bg-brand-600 text-white' : 'ring-1 ring-ink-300'
                            }`}
                          >
                            {on && <CheckIcon className="size-3.5" />}
                          </span>
                          <span className="font-semibold text-ink-900">{a.name}</span>
                          <span className="text-ink-500"> · {a.phone}</span>
                          <span className="mt-0.5 block text-ink-700">
                            {[a.line1, a.line2, a.landmark, `${a.city} ${a.pincode}`]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-sm text-ink-700">{t.checkout.noAddress}</p>
              )}
              <details
                open={addresses.length === 0}
                className="group rounded-2xl border border-dashed border-ink-300 p-3"
              >
                <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-brand-700">
                  <PlusIcon className="size-4 transition group-open:rotate-45" />
                  {t.checkout.addAddress}
                </summary>
                <div className="mt-3">
                  <AddressForm
                    defaults={{
                      name: user.fullName ?? '',
                      phone: user.phone ?? '',
                      city: loc?.city,
                      state: loc?.state,
                      pincode: loc?.pincode,
                    }}
                  />
                </div>
              </details>
            </section>
          ) : (
            <p className="flex items-center gap-2 rounded-2xl bg-brand-50 px-4 py-3 text-sm font-medium text-ink-900 ring-1 ring-brand-200">
              <StoreIcon className="size-5 text-brand-600" />
              {t.checkout.pickupOnly}
            </p>
          )}

          <section className={`space-y-3 ${card}`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-lg font-extrabold">
                <SectionIcon>
                  <BoxIcon className="size-4" />
                </SectionIcon>
                {t.checkout.itemsTitle}
              </h2>
              <Link href="/cart" className="text-sm font-semibold text-brand-700 hover:underline">
                {t.checkout.review}
              </Link>
            </div>
            <ul className="divide-y divide-ink-100 rounded-2xl text-sm ring-1 ring-ink-300/50">
              {view.lines.map((l) => (
                <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <span className="min-w-0">
                    <span className="font-medium text-ink-900">
                      {l.productName}
                      {l.title && l.title !== 'Standard' ? ` (${l.title})` : ''}
                    </span>
                    <span className="ml-2 rounded-full bg-canvas px-2 py-0.5 text-xs font-bold text-ink-700 tabular-nums ring-1 ring-ink-300/60">
                      × {l.quantity}
                    </span>
                    {l.problem && (
                      <span className="mt-1 block font-medium text-danger">
                        {t.cart.problems[l.problem]}
                      </span>
                    )}
                  </span>
                  {l.unitPricePaise != null && (
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatInr(l.unitPricePaise * l.quantity)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <FulfilmentSwitch view={view} />
            <ShipmentList shipments={view.shipments} pickupStores={view.pickupStores} />
          </section>
        </div>
        <aside className="lg:sticky lg:top-24">
          <section className={`space-y-4 ${card}`}>
            <h2 className="font-display text-lg font-extrabold">{t.cart.summary}</h2>
            {problem && (
              <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
                {couponMessage(problem)}
              </p>
            )}
            {!view.ready && (
              <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
                {t.cart.fixProblems}
              </p>
            )}
            {view.quote && <PriceSummary quote={view.quote} />}
            <PlaceOrderForm
              idempotencyKey={randomUUID().replace(/-/g, '')}
              addressId={address?.id ?? null}
              expectedTotalPaise={total}
              codAvailable={codEnabled && needsAddress && !backorder}
              payAtStoreAvailable={
                payAtStore && !needsAddress && !backorder && total > 0 && total <= payAtStoreMax
              }
              labelPayAtStore={format(t.checkout.placeOrderStore, { amount: formatInr(total) })}
              labelPrepaid={format(t.checkout.placeOrder, { amount: formatInr(total) })}
              labelCod={format(t.checkout.placeOrderCod, { amount: formatInr(total) })}
              disabled={!ready}
            />
            <p className="flex items-center justify-center gap-1.5 text-xs text-ink-500">
              <ClockIcon className="size-3.5" />
              {format(t.checkout.holdNotice, { minutes: ttl })}
            </p>
            <SecureNote />
          </section>
        </aside>
      </div>
    </div>
  );
}

function SectionIcon({ children }: { children: React.ReactNode }) {
  return (
    <span className="grid size-8 place-items-center rounded-xl bg-gradient-to-br from-brand-100 to-accent-100 text-brand-700">
      {children}
    </span>
  );
}
