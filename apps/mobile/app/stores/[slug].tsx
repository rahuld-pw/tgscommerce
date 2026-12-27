import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Linking, Text, View } from 'react-native';
import { OpenPill } from '../../components/open-pill';
import { ProductCard } from '../../components/product-card';
import { Button, Card, ErrorBox, H2, Loading, Muted, Screen } from '../../components/ui';
import { api, call } from '../../lib/api';
import { format, t } from '../../lib/i18n';
import { directionsUrl } from '../../lib/stores';
import { useLoad } from '../../lib/use-load';

const S = t.stores;

/** One store (D-188). */
export default function StoreScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const r = useLoad(
    async () => call(api.GET('/stores/{slug}', { params: { path: { slug } } })),
    [slug],
  );
  if (r.loading && !r.data) return <Loading />;
  if (!r.data)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );
  const { store, open, queueWaiting, inStock } = r.data;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: store.name }} />
      <Card>
        <Text className="text-2xl font-extrabold text-ink-900">{store.name}</Text>
        <Muted>{`${store.addressLine}, ${store.city}, ${store.state} ${store.pincode}`}</Muted>
        <OpenPill open={open} />
        <Button
          title={S.directions}
          icon="navigate"
          onPress={() => void Linking.openURL(directionsUrl(store))}
        />
        {store.phone ? (
          <Button
            title={S.call}
            icon="call"
            variant="secondary"
            onPress={() => void Linking.openURL(`tel:${store.phone}`)}
          />
        ) : null}
      </Card>
      <Card testID="store-queue">
        <H2>{S.queue}</H2>
        <Text className="text-xl font-extrabold text-ink-900">
          {queueWaiting === 0 ? S.queueNone : format(S.queueSome, { n: queueWaiting })}
        </Text>
      </Card>
      <Card>
        <H2>{S.hours}</H2>
        {store.hours.map((h) => (
          <View key={h.day} className="flex-row justify-between py-1">
            <Text className="text-sm text-ink-700">{S.days[h.day]}</Text>
            <Text className="text-sm font-semibold text-ink-900">
              {h.ranges.length ? h.ranges.map(([a, b]) => `${a}–${b}`).join(', ') : S.closedDay}
            </Text>
          </View>
        ))}
      </Card>
      {store.schools.length ? (
        <Card>
          <H2>{S.schools}</H2>
          {store.schools.map((s) => (
            <Text
              key={s.slug}
              onPress={() => router.push(`/school/${s.slug}`)}
              className="py-1 text-sm font-semibold text-brand-700"
            >
              {s.name}
            </Text>
          ))}
        </Card>
      ) : null}
      <H2>{S.inStock}</H2>
      <Muted>{S.inStockIntro}</Muted>
      {inStock.length ? (
        <View className="flex-row flex-wrap justify-between gap-y-3">
          {inStock.map((p) => (
            <ProductCard key={p.id} p={p} />
          ))}
        </View>
      ) : (
        <Muted>{S.noStock}</Muted>
      )}
    </Screen>
  );
}
