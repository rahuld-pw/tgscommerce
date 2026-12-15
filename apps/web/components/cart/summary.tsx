import type { CartQuote, PlanShipment } from '@gk/core';
import { etaText, formatInr, shortDate } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

export function PriceSummary({ quote }: { quote: CartQuote }) {
  const x = quote.totals;
  const row = (label: string, value: string, testId?: string, tone = '') => (
    <div className={`flex justify-between ${tone}`}>
      <dt>{label}</dt>
      <dd data-testid={testId}>{value}</dd>
    </div>
  );
  return (
    <dl className="space-y-1 text-sm">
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
      <div className="flex justify-between border-t border-ink-300 pt-2 text-base font-semibold">
        <dt>{t.cart.total}</dt>
        <dd data-testid="sum-total">{formatInr(x.totalPaise)}</dd>
      </div>
      {x.savingsPaise > 0 && (
        <p className="text-success">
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

export function ShipmentList({ shipments }: { shipments: PlanShipment[] }) {
  if (!shipments.length) return null;
  return (
    <section className="space-y-1 text-sm" data-testid="shipments">
      <h2 className="font-semibold">
        {shipments.length === 1
          ? t.cart.oneShipment
          : format(t.cart.shipments, { n: shipments.length })}
      </h2>
      <ul className="list-disc space-y-0.5 pl-5 text-ink-700">
        {shipments.map((s) => (
          <li key={s.key}>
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
          </li>
        ))}
      </ul>
    </section>
  );
}
