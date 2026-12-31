import { Image, ScrollView, View, useWindowDimensions } from 'react-native';
import { mediaUrl } from '../lib/config';
import { shadow } from './ui';

/** Swipeable photos of a product or kit (first one first). Renders nothing without images. */
export function ImageStrip({ images }: { images: { key: string; alt: string }[] }) {
  const { width } = useWindowDimensions();
  if (!images.length) return null;
  return (
    <View className="overflow-hidden rounded-3xl bg-surface" style={shadow}>
      <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
        {images.map((im) => (
          <Image
            key={im.key}
            accessibilityLabel={im.alt}
            source={{ uri: mediaUrl(im.key)! }}
            style={{ width: width - 32 }}
            className="h-72"
            resizeMode="contain"
          />
        ))}
      </ScrollView>
    </View>
  );
}
