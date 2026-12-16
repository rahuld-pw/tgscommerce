import * as ImagePicker from 'expo-image-picker';
import { Alert, Image, Pressable, Text, View } from 'react-native';
import { t } from '../lib/i18n';
import { Button } from './ui';

export interface Photo {
  uri: string;
  name: string;
  type: string;
}

/** Take proof photos with the camera (max `max`), shown as removable thumbnails. */
export function PhotoPicker({
  photos,
  onChange,
  max = 4,
  label,
}: {
  photos: Photo[];
  onChange: (p: Photo[]) => void;
  max?: number;
  label: string;
}) {
  const take = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(t.mobile.photos.permission);
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ quality: 0.6, mediaTypes: ['images'] });
    if (r.canceled || !r.assets[0]) return;
    const a = r.assets[0];
    onChange([
      ...photos,
      {
        uri: a.uri,
        name: a.fileName ?? `photo-${Date.now()}.jpg`,
        type: a.mimeType ?? 'image/jpeg',
      },
    ]);
  };
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium text-ink-700">{label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {photos.map((p, i) => (
          <Pressable
            key={p.uri}
            accessibilityLabel={t.mobile.photos.remove}
            onPress={() => onChange(photos.filter((_, j) => j !== i))}
          >
            <Image source={{ uri: p.uri }} className="h-20 w-20 rounded-md" />
          </Pressable>
        ))}
      </View>
      {photos.length < max ? (
        <Button title={t.mobile.photos.take} variant="secondary" onPress={() => void take()} />
      ) : null}
    </View>
  );
}

/** Append photos to a FormData under `field` (React Native's {uri,name,type} file form). */
export function appendPhotos(form: FormData, field: string, photos: Photo[]) {
  for (const p of photos) form.append(field, p as unknown as Blob);
}
