import { Link } from 'expo-router';
import { colors } from '@gk/ui-tokens';
import { Pressable, Text, View } from 'react-native';
import { Icon } from './ui';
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
        className="flex-row items-center gap-2 rounded-2xl border border-brand-100 bg-surface px-3 py-2.5 active:bg-brand-50"
      >
        <View className="h-8 w-8 items-center justify-center rounded-full bg-brand-50">
          <Icon name={pickup ? 'storefront' : 'location'} size={16} color={colors.brand[600]} />
        </View>
        <Text numberOfLines={1} className="flex-1 text-sm font-semibold text-ink-900">
          {pincode
            ? format(pickup ? t.mobile.location.collectIn : t.mobile.location.deliverTo, {
                pincode,
                city: city ?? '',
              })
            : t.mobile.location.set}
        </Text>
        <Text className="text-sm font-semibold text-brand-600">{t.location.change}</Text>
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
      className="flex-row items-center gap-2 rounded-2xl bg-accent-50 p-3"
    >
      <Icon name="storefront-outline" size={18} color={colors.accent[700]} />
      <Text className="flex-1 text-sm text-ink-700">
        {format(t.location.pickupOn, { city: city ?? pincode })}
      </Text>
      <Pressable accessibilityRole="button" onPress={() => void setMode('delivery')}>
        <Text className="text-sm font-semibold text-brand-700">{t.mobile.location.showAll}</Text>
      </Pressable>
    </View>
  );
}
