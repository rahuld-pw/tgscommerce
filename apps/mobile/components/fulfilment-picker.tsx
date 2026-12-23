import { Text } from 'react-native';
import type { Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { Chips, Muted } from './ui';

export type Choice = { fulfilment: 'delivery' } | { fulfilment: 'pickup'; locationId: string };
export const choiceKey = (c: Choice | null) =>
  !c ? '' : c.fulfilment === 'delivery' ? 'delivery' : c.locationId;

/** Default: delivery when possible, else the first pickup store; pickup first when preferred. */
export function defaultChoice(
  a: Schemas['ItemAvailability'] | undefined,
  preferPickup = false,
): Choice | null {
  if (!a) return null;
  const p = a.pickupLocations[0];
  if (preferPickup && p) return { fulfilment: 'pickup', locationId: p.locationId };
  if (a.bestDelivery) return { fulfilment: 'delivery' };
  return p ? { fulfilment: 'pickup', locationId: p.locationId } : null;
}

/** Pickup stores and home delivery for one SKU at the chosen pincode. */
export function FulfilmentPicker({
  availability,
  value,
  onChange,
  pincode,
}: {
  availability: Schemas['ItemAvailability'] | undefined;
  value: Choice | null;
  onChange: (c: Choice) => void;
  pincode: string | null;
}) {
  if (!pincode) return <Muted>{t.catalog.chooseLocationFirst}</Muted>;
  if (!availability) return null;
  if (!availability.serviceable)
    return (
      <Text className="text-sm text-danger">
        {availability.reason === 'out_of_stock'
          ? t.catalog.outOfStock
          : format(t.catalog.unavailableHere, { pincode })}
      </Text>
    );
  const d = availability.bestDelivery;
  const options = [
    ...(d
      ? [
          {
            value: 'delivery',
            label: `${d.backorder ? `${t.catalog.backorderTag} · ` : ''}${t.catalog.deliverToMe} · ${
              d.etaMinDays === d.etaMaxDays
                ? format(t.catalog.deliveryInExact, { n: d.etaMinDays })
                : format(t.catalog.deliveryIn, { min: d.etaMinDays, max: d.etaMaxDays })
            }`,
          },
        ]
      : []),
    ...availability.pickupLocations.map((p) => ({
      value: p.locationId,
      label: `${p.backorder ? `${t.catalog.backorderTag} · ` : ''}${format(t.catalog.pickupHere, { name: p.name })} · ${
        p.ready.when === 'today'
          ? t.catalog.today
          : p.ready.when === 'tomorrow'
            ? t.catalog.tomorrow
            : format(t.catalog.onDate, { date: istDate(p.ready.date) })
      }`,
    })),
  ];
  const onlyBackorder =
    availability.backorderDays !== null &&
    [...availability.pickupLocations, ...availability.deliveryOptions].every((o) => o.backorder);
  return (
    <>
      {onlyBackorder ? (
        <Text className="text-sm text-ink-700" testID="backorder-note">
          {format(t.catalog.backorderNote, { days: availability.backorderDays! })}
        </Text>
      ) : null}
      <Chips
        options={options}
        value={choiceKey(value)}
        onChange={(v) =>
          onChange(
            v === 'delivery' ? { fulfilment: 'delivery' } : { fulfilment: 'pickup', locationId: v },
          )
        }
      />
    </>
  );
}
