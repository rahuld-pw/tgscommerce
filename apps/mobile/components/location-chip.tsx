import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';

export function LocationChip() {
  const { pincode, city, mode } = useLocation();
  const pickup = !!pincode && mode === 'pickup';
  return (
    <Link href="/location" asChild>
      <Pressable
        testID="location-chip"
        accessibilityRole="button"
        className="flex-row items-center gap-2 rounded-md bg-brand-50 px-3 py-2"
      >
        <Text>{pickup ? '🏫' : '📍'}</Text>
        <Text className="flex-1 text-sm text-brand-700">
          {pincode
            ? format(pickup ? t.mobile.location.collectIn : t.mobile.location.deliverTo, {
                pincode,
                city: city ?? '',
              })
            : t.mobile.location.set}
        </Text>
        <Text className="text-sm font-semibold text-brand-700">{t.location.change}</Text>
      </Pressable>
    </Link>
  );
}

/** Shown above listings while they only hold items a store in the shopper's city can hand over. */
export function PickupBanner() {
  const { pincode, city, mode, setMode } = useLocation();
  if (!pincode || mode !== 'pickup') return null;
  return (
    <View
      testID="pickup-banner"
      className="flex-row items-center gap-2 rounded-md border border-blue-200 bg-blue-50 p-3"
    >
      <Text className="flex-1 text-sm text-ink-700">
        {format(t.location.pickupOn, { city: city ?? pincode })}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => void setMode('delivery')}>
        <Text className="text-sm font-semibold text-brand-700">{t.mobile.location.showAll}</Text>
      </Pressable>
    </View>
  );
}
