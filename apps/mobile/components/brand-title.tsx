import { Image, Text, View } from 'react-native';
import { useBrand } from '../lib/brand';

/** Shop header title: the admin's logo (if any) and shop name (D-122). */
export function BrandTitle() {
  const b = useBrand();
  return (
    <View className="flex-row items-center gap-2" accessibilityLabel={b.shopName}>
      {b.logoUrl ? (
        <Image
          source={{ uri: b.logoUrl }}
          accessibilityIgnoresInvertColors
          style={{ height: 28, width: 96 }}
          resizeMode="contain"
        />
      ) : null}
      {b.showName || !b.logoUrl ? (
        <Text className="text-lg font-bold text-ink-900">{b.shopName}</Text>
      ) : null}
    </View>
  );
}
