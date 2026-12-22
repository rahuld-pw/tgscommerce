import { Link, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LocationChip, PickupBanner } from '../../components/location-chip';
import { ProductCard } from '../../components/product-card';
import { Empty, ErrorBox, Field, H2, Loading, Notice, Screen } from '../../components/ui';
import { api, call } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useLocation } from '../../lib/location';
import { useLoad } from '../../lib/use-load';

export default function Home() {
  const { pincode, mode } = useLocation();
  const pickup = !!pincode && mode === 'pickup';
  const [q, setQ] = useState('');
  const home = useLoad(async () => {
    const [cats, schools, products] = await Promise.all([
      call(api.GET('/categories')),
      call(api.GET('/schools')),
      call(
        api.GET('/products', {
          params: {
            query: {
              pageSize: 12,
              page: 1,
              ...(pincode ? { pincode } : {}),
              ...(pickup ? { mode: 'pickup' as const } : {}),
            },
          },
        }),
      ),
    ]);
    return { cats: cats.categories, schools: schools.schools, products: products.items };
  }, [pincode, pickup]);

  return (
    <Screen refreshing={home.refreshing} onRefresh={home.refresh}>
      <LocationChip />
      <PickupBanner />
      {!pincode ? <Notice message={t.location.noLocationBanner} /> : null}
      <Field
        label={t.catalog.search}
        placeholder={t.catalog.searchPlaceholder}
        value={q}
        onChangeText={setQ}
        returnKeyType="search"
        onSubmitEditing={() => q.trim() && router.push({ pathname: '/search', params: { q } })}
      />
      {home.loading && !home.data ? <Loading /> : null}
      {home.error ? <ErrorBox message={home.error} onRetry={home.reload} /> : null}
      <Pressable
        testID="booklists-banner"
        accessibilityRole="link"
        onPress={() => router.push('/booklists')}
        className="flex-row items-center gap-3 rounded-2xl bg-brand-600 p-4 active:bg-brand-700"
      >
        <Text className="text-3xl">📚</Text>
        <View className="flex-1">
          <Text className="text-base font-bold text-white">{t.growth.booklists.shopTitle}</Text>
          <Text className="text-sm text-white/90">{t.mobile.growth.booklistsHint}</Text>
        </View>
        <Text className="text-2xl text-white">›</Text>
      </Pressable>
      {home.data ? (
        <>
          <H2>{t.catalog.shopBySchool}</H2>
          <View className="flex-row flex-wrap gap-2">
            {home.data.schools.map((s) => (
              <Link key={s.id} href={`/school/${s.slug}`} asChild>
                <Pressable className="rounded-md border border-ink-300 bg-surface px-3 py-2">
                  <Text className="text-sm font-medium text-ink-900">{s.name}</Text>
                  <Text className="text-xs text-ink-500">{s.city}</Text>
                </Pressable>
              </Link>
            ))}
          </View>
          <H2>{t.catalog.shopByCategory}</H2>
          <View className="flex-row flex-wrap gap-2">
            {home.data.cats.map((c) => (
              <Link key={c.id} href={`/category/${c.slug}`} asChild>
                <Pressable className="rounded-full bg-brand-50 px-3 py-2">
                  <Text className="text-sm text-brand-700">{c.name}</Text>
                </Pressable>
              </Link>
            ))}
          </View>
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {home.data.products.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </View>
          {home.data.products.length === 0 ? <Empty message={t.catalog.noResults} /> : null}
        </>
      ) : null}
    </Screen>
  );
}
