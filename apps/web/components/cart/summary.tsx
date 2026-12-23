import type { CartQuote, PickupStore, PlanShipment } from '@gk/core';
import { etaText, formatInr, shortDate } from '@/lib/catalog-format';
import { SparkIcon, StoreIcon, TruckIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';

export function PriceSummary({ quote }: { quote: CartQuote }) {
  const x = quote.totals;
  const row = (label: string, value: string, testId?: string, tone = '') => (
    <div className={`flex justify-between ${tone}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
  return (
    <dl className="space-y-2 text-sm">
      {x.mrpPaise > x.subtotalPaise &&
        row(t.cart.mrp, formatInr(x.mrpPaise), undefined, 'text-ink-500')}
      {row(t.cart.itemsTotal, formatInr(x.subtotalPaise))}
      {x.offerDiscountPaise > 0 &&
        row(t.cart.offers, `− ${formatInr(x.offerDiscountPaise)}`, 'sum-offers', 'text-success')}
      {x.couponDiscountPaise > 0 &&
        row(
          `${t.cart.couponDiscount} (${quote.coupon?.code ?? ''})`,
          `− ${formatInr(x.couponDiscountPaise)}`,
          'sum-coupon',
          'text-success',
        )}
      {row(
        t.cart.deliveryFee,
        x.shippingPaise === 0 ? t.cart.free : formatInr(x.shippingPaise),
        'sum-shipping',
      )}
      <div className="flex items-baseline justify-between border-t border-dashed border-ink-300 pt-3">
        <dt className="font-semibold text-ink-900">{t.cart.total}</dt>
        <dd className="font-display text-2xl font-extrabold tabular-nums" data-testid="sum-total">
          {formatInr(x.totalPaise)}
        </dd>
      </div>
      {x.savingsPaise > 0 && (
        <p className="flex items-center gap-1.5 rounded-xl bg-success/10 px-3 py-2 font-semibold text-success">
          <SparkIcon className="size-4" />
          {format(t.cart.savings, { amount: formatInr(x.savingsPaise) })}
        </p>
      )}
      <p className="text-xs text-ink-500">{t.cart.gstIncluded}</p>
    </dl>
  );
}

const modeText = (m: PlanShipment['mode']) =>
  m === 'own_delivery'
    ? t.catalog.ownDelivery
    : m === 'courier'
      ? t.catalog.courier
      : t.cart.delivery;

export function ShipmentList({
  shipments,
  pickupStores = [],
}: {
  shipments: PlanShipment[];
  pickupStores?: PickupStore[];
}) {
  const stores = new Map(pickupStores.map((p) => [p.locationId, p]));
  if (!shipments.length) return null;
  return (
    <section
      className="space-y-2 rounded-2xl bg-white p-4 text-sm shadow-card ring-1 ring-ink-300/60"
      data-testid="shipments"
    >
      <h2 className="font-semibold text-ink-900">
        {shipments.length === 1
          ? t.cart.oneShipment
          : format(t.cart.shipments, { n: shipments.length })}
      </h2>
      <ul className="space-y-2 text-ink-700">
        {shipments.map((s) => (
          <li key={s.key} className="flex items-start gap-3">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-100 to-accent-100 text-brand-700">
              {s.mode === 'pickup' ? (
                <StoreIcon className="size-4" />
              ) : (
                <TruckIcon className="size-4" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              {s.mode === 'pickup'
                ? format(t.cart.shipmentPickup, {
                    name: s.locationName,
                    date: shortDate(s.readyDate ?? ''),
                  })
                : format(t.cart.shipmentDelivery, {
                    mode: modeText(s.mode),
                    name: s.locationName,
                    eta: etaText(s.etaMinDays, s.etaMaxDays),
                  })}
              {s.awaitingTransfer && ` (${t.cart.awaitingTransfer})`}
              {s.backorder && (
                <span className="block text-xs text-ink-500" data-testid="shipment-backorder">
                  {t.cart.backorder}
                </span>
              )}
              {s.mode === 'pickup' && stores.get(s.locationId) && (
                <PickupAddress store={stores.get(s.locationId)!} />
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where to collect a pickup order: store name, address and phone. */
function PickupAddress({ store }: { store: PickupStore }) {
  return (
    <address
      className="mt-1 rounded-xl bg-brand-50/60 px-3 py-2 text-xs not-italic text-ink-700 ring-1 ring-brand-600/10"
      data-testid="pickup-address"
    >
      <span className="block font-semibold text-ink-900">{store.name}</span>
      {store.addressLine}, {store.city} {store.pincode}
      {store.phone && (
        <span className="block">
          {t.cart.storePhone}{' '}
          <a href={`tel:${store.phone}`} className="font-medium text-brand-700">
            {store.phone}
          </a>
        </span>
      )}
    </address>
  );
}
