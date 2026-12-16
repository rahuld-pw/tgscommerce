import { Link } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';

export function LocationChip() {
  const { pincode, city } = useLocation();
  return (
    <Link href="/location" asChild>
      <Pressable
        testID="location-chip"
        accessibilityRole="button"
        className="flex-row items-center gap-2 rounded-md bg-brand-50 px-3 py-2"
      >
        <Text>📍</Text>
        <Text className="flex-1 text-sm text-brand-700">
          {pincode
            ? format(t.mobile.location.deliverTo, { pincode, city: city ?? '' })
            : t.mobile.location.set}
        </Text>
        <Text className="text-sm font-semibold text-brand-700">{t.location.change}</Text>
      </Pressable>
    </Link>
  );
}
