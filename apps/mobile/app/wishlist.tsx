import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { Share, Text, View } from 'react-native';
import { ProductCard } from '../components/product-card';
import { Button, Empty, ErrorBox, H2, Loading, Muted, Screen } from '../components/ui';
import { api, call, errorText } from '../lib/api';
import { useBrand } from '../lib/brand';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

const W = t.wishlist;

/** Saved items per child, each list shareable with family (D-181). */
export default function Wishlist() {
  const { user } = useSession();
  const { pincode } = useLocation();
  const brand = useBrand();
  const r = useLoad(
    async () =>
      user
        ? (await call(api.GET('/me/wishlist', { params: { query: pincode ? { pincode } : {} } })))
            .groups
        : [],
    [user?.userId, pincode],
  );
  const [error, setError] = useState<string | null>(null);
  if (!user)
    return (
      <Screen>
        <Stack.Screen options={{ title: W.title }} />
        <Button title={W.signIn} onPress={() => router.push('/login')} />
      </Screen>
    );
  if (r.loading && !r.data) return <Loading />;
  const share = async (childId: string | null, name: string) => {
    setError(null);
    try {
      const s = await call(api.POST('/me/wishlist/share', { body: { childId } }));
      await Share.share({
        message: format(W.shareText, { name, shop: brand.shopName, link: s.url }),
      });
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: W.title }} />
      <Muted>{W.intro}</Muted>
      {error ? <ErrorBox message={error} /> : null}
      {r.error ? <ErrorBox message={r.error} /> : null}
      {!r.data?.length ? <Empty message={W.empty} icon="heart-outline" /> : null}
      {r.data?.map((g) => {
        const name = g.childName ?? W.general;
        return (
          <View key={g.childId ?? 'family'} className="gap-2" testID="wishlist-group">
            <H2>{name}</H2>
            <Button
              title={W.share}
              variant="secondary"
              icon="share-social-outline"
              onPress={() => share(g.childId, name)}
            />
            <Text className="text-xs text-ink-500">{W.shareHint}</Text>
            <View className="flex-row flex-wrap justify-between gap-y-3">
              {g.items.map((p) => (
                <ProductCard key={p.wishlistItemId} p={p} />
              ))}
            </View>
          </View>
        );
      })}
    </Screen>
  );
}
