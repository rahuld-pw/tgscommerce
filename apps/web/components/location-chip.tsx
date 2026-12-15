import { format, t } from '@/lib/i18n';
import { currentLocation, ipHint } from '@/server/location';
import { LocationPicker } from './location-picker';

/** Header chip showing where we deliver; opens the picker. */
export async function LocationChip() {
  const [loc, hint] = await Promise.all([currentLocation(), ipHint()]);
  const label = loc
    ? format(t.location.deliveringTo, { pincode: loc.pincode, city: loc.city })
    : t.location.choose;
  return (
    <LocationPicker
      label={label}
      hasLocation={!!loc}
      prefillPincode={loc?.pincode ?? hint?.pincode ?? ''}
      suggestedPlace={!loc ? (hint?.city ?? hint?.pincode ?? null) : null}
      messages={t.location}
    />
  );
}
