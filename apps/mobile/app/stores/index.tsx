import { Stack, router } from 'expo-router';
import { Linking, Pressable, Text, View } from 'react-native';
import { OpenPill } from '../../components/open-pill';
import {
  Button,
  Empty,
  ErrorBox,
  GradientPanel,
  Loading,
  Screen,
  shadow,
} from '../../components/ui';
import { api, call } from '../../lib/api';
import { t } from '../../lib/i18n';
import { directionsUrl } from '../../lib/stores';
import { useLoad } from '../../lib/use-load';

const S = t.stores;

/** Stores with hours and directions (D-188). */
export default function Stores() {
  const r = useLoad(async () => (await call(api.GET('/stores'))).stores, []);
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: S.title }} />
      <GradientPanel theme="brand">
        <Text className="text-2xl font-extrabold text-white">{S.title}</Text>
        <Text className="text-sm text-white/85">{S.intro}</Text>
      </GradientPanel>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.loading && !r.data ? <Loading /> : null}
      {r.data && !r.data.length ? <Empty icon="storefront-outline" message={S.none} /> : null}
      {r.data?.map((s) => (
        <Pressable
          key={s.slug}
          onPress={() => router.push(`/stores/${s.slug}`)}
          style={shadow}
          className="gap-2 rounded-2xl bg-surface p-4 active:bg-ink-100"
          testID="store-row"
        >
          <Text className="text-lg font-bold text-ink-900">{s.name}</Text>
          <Text className="text-sm text-ink-500">
            {s.addressLine}, {s.city} {s.pincode}
          </Text>
          <OpenPill open={s.open} />
          <View className="pt-1">
            <Button
              title={S.directions}
              icon="navigate"
              variant="secondary"
              onPress={() => void Linking.openURL(directionsUrl(s))}
            />
          </View>
        </Pressable>
      ))}
    </Screen>
  );
}
