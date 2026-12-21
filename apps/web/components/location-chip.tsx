import { pickupStoresNear } from '@gk/core';
import { t } from '@/lib/i18n';
import { db } from '@/server/db';
import { currentLocation, ipHint, shopMode } from '@/server/location';
import { LocationPicker } from './location-picker';

/** Header chip showing the chosen city and pincode (and delivery or pickup); opens the picker. */
export async function LocationChip() {
  const [loc, hint, mode] = await Promise.all([currentLocation(), ipHint(), shopMode()]);
  const stores = loc ? await pickupStoresNear(db(), loc.pincode).catch(() => []) : [];
  return (
    <LocationPicker
      current={loc ? { city: loc.city, state: loc.state, pincode: loc.pincode } : null}
      mode={mode}
      stores={stores.map((s) => ({
        locationId: s.locationId,
        name: s.schoolName ?? s.name,
        addressLine: s.addressLine,
        city: s.city,
        pincode: s.pincode,
      }))}
      prefillPincode={loc?.pincode ?? hint?.pincode ?? ''}
      suggestedPlace={!loc ? (hint?.city ?? hint?.pincode ?? null) : null}
      messages={t.location}
    />
  );
}
