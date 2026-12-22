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
import { Card } from '@gk/ui';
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
      <Card className="mx-auto max-w-xl space-y-2 text-center">
        <p>{t.cart.empty}</p>
        <Link href="/" className="text-brand-700 underline">
          {t.cart.continueShopping}
        </Link>
      </Card>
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
  const problem = view.quote?.couponProblem;
  const ready = view.ready && !!view.quote && !problem && (!needsAddress || !!address);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <h1 className="text-2xl font-semibold">{t.checkout.title}</h1>
        {needsAddress ? (
          <section className="space-y-3" aria-labelledby="addr">
            <h2 id="addr" className="font-semibold">
              {t.checkout.address}
            </h2>
            {addresses.length > 0 ? (
              <ul className="space-y-2" data-testid="addresses">
                {addresses.map((a) => (
                  <li key={a.id}>
                    <Link
                      href={`/checkout?address=${a.id}` as Route}
                      aria-current={a.id === address?.id ? 'true' : undefined}
                      className={`block rounded-md border p-3 text-sm ${a.id === address?.id ? 'border-brand-600 bg-brand-50' : 'border-ink-300'}`}
                    >
                      <span className="font-medium">{a.name}</span> · {a.phone}
                      <span className="block text-ink-700">
                        {[a.line1, a.line2, a.landmark, `${a.city} ${a.pincode}`]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-700">{t.checkout.noAddress}</p>
            )}
            <details open={addresses.length === 0} className="rounded-md border border-ink-300 p-3">
              <summary className="cursor-pointer text-sm font-medium text-brand-700">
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
          <p className="text-sm text-ink-700">{t.checkout.pickupOnly}</p>
        )}

        <section className="space-y-2">
          <ul className="divide-y divide-ink-100 rounded-md border border-ink-300 bg-white text-sm">
            {view.lines.map((l) => (
              <li key={l.id} className="flex justify-between gap-2 p-3">
                <span>
                  {l.productName}
                  {l.title && l.title !== 'Standard' ? ` (${l.title})` : ''} × {l.quantity}
                  {l.problem && (
                    <span className="block text-danger">{t.cart.problems[l.problem]}</span>
                  )}
                </span>
                {l.unitPricePaise != null && (
                  <span>{formatInr(l.unitPricePaise * l.quantity)}</span>
                )}
              </li>
            ))}
          </ul>
          <FulfilmentSwitch view={view} />
          <ShipmentList shipments={view.shipments} pickupStores={view.pickupStores} />
          <Link href="/cart" className="text-sm text-brand-700 underline">
            {t.checkout.review}
          </Link>
        </section>
      </div>
      <aside>
        <Card className="space-y-4">
          <h2 className="font-semibold">{t.cart.summary}</h2>
          {problem && <p className="text-sm text-danger">{couponMessage(problem)}</p>}
          {!view.ready && <p className="text-sm text-danger">{t.cart.fixProblems}</p>}
          {view.quote && <PriceSummary quote={view.quote} />}
          <PlaceOrderForm
            idempotencyKey={randomUUID().replace(/-/g, '')}
            addressId={address?.id ?? null}
            expectedTotalPaise={total}
            codAvailable={codEnabled && needsAddress}
            payAtStoreAvailable={payAtStore && !needsAddress && total > 0 && total <= payAtStoreMax}
            labelPayAtStore={format(t.checkout.placeOrderStore, { amount: formatInr(total) })}
            labelPrepaid={format(t.checkout.placeOrder, { amount: formatInr(total) })}
            labelCod={format(t.checkout.placeOrderCod, { amount: formatInr(total) })}
            disabled={!ready}
          />
          <p className="text-xs text-ink-500">{format(t.checkout.holdNotice, { minutes: ttl })}</p>
        </Card>
      </aside>
    </div>
  );
}
