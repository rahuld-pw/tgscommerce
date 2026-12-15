import type { ItemAvailability } from '@gk/core';
import { etaText, readyText } from '@/lib/catalog-format';
import { format, t } from '@/lib/i18n';

/** Pickup locations and delivery options for one SKU at the shopper's pincode (SPEC §4). */
export function FulfilmentOptions({
  item,
  pincode,
}: {
  item: ItemAvailability | undefined;
  pincode: string | null;
}) {
  if (!pincode) return <p className="text-sm text-ink-700">{t.catalog.chooseLocationFirst}</p>;
  if (!item || !item.serviceable) {
    return (
      <p className="text-sm font-medium text-danger" data-testid="unavailable">
        {item?.reason === 'out_of_stock'
          ? t.catalog.outOfStock
          : format(t.catalog.unavailableHere, { pincode })}
      </p>
    );
  }
  return (
    <ul className="space-y-2 text-sm" data-testid="fulfilment-options">
      {item.pickupLocations.map((p) => (
        <li key={p.locationId} className="rounded-md border border-ink-300 p-2">
          <p className="font-medium text-ink-900">{format(t.catalog.pickupAt, { name: p.name })}</p>
          <p className="text-success">
            {format(t.catalog.pickupReady, { when: readyText(p.ready.when, p.ready.date) })}
          </p>
        </li>
      ))}
      {item.deliveryOptions.slice(0, 2).map((d) => (
        <li key={`${d.locationId}-${d.mode}`} className="rounded-md border border-ink-300 p-2">
          <p className="font-medium text-ink-900">{etaText(d.etaMinDays, d.etaMaxDays)}</p>
          <p className="text-ink-500">
            {d.mode === 'own_delivery' ? t.catalog.ownDelivery : t.catalog.courier} ·{' '}
            {format(t.catalog.deliveryFrom, { name: d.name })}
          </p>
        </li>
      ))}
    </ul>
  );
}
