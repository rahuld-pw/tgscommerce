import { colors } from '@gk/ui-tokens';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SeasonBanner } from '../../components/season-banner';
import { DealCard } from '../../components/deal-card';
import { HeroSlider } from '../../components/hero-slider';
import { RecentlyViewed } from '../../components/recently-viewed';
import { SearchSuggest } from '../../components/search-suggest';
import { LocationChip, PickupBanner } from '../../components/location-chip';
import { ProductCard } from '../../components/product-card';
import {
  ActionTile,
  Empty,
  ErrorBox,
  GridSkeleton,
  Icon,
  Notice,
  Screen,
  SectionHeader,
  Skeleton,
  shadow,
  type IconName,
} from '../../components/ui';
import { api, call } from '../../lib/api';
import { tap } from '../../lib/haptics';
import { format, t } from '../../lib/i18n';
import { useLocation } from '../../lib/location';
import { categoryIcon } from '../../lib/logic';
import { useSession } from '../../lib/session';
import { TILE_TONES } from '../../lib/themes';
import { useLoad } from '../../lib/use-load';

const h = t.mobile.home;

function QuickLink({
  icon,
  label,
  tone,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  tone: { bg: string; fg: string };
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="link"
      onPress={() => {
        tap();
        onPress();
      }}
      className="flex-1 items-center gap-1.5 active:opacity-70"
    >
      <View
        style={[{ backgroundColor: tone.bg }, shadow]}
        className="h-14 w-14 items-center justify-center rounded-2xl"
      >
        <Icon name={icon} size={26} color={tone.fg} />
      </View>
      <Text numberOfLines={1} className="text-xs font-semibold text-ink-700">
        {label}
      </Text>
    </Pressable>
  );
}

export default function Home() {
  const { pincode, mode } = useLocation();
  const { user } = useSession();
  const pickup = !!pincode && mode === 'pickup';
  const [q, setQ] = useState('');
  const [typing, setTyping] = useState(false);
  const home = useLoad(async () => {
    const [cats, schools, products, marketing, deal] = await Promise.all([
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
      // Older servers have no /home: the app still works, without slides.
      call(api.GET('/home', { params: { query: pincode ? { pincode } : {} } })).catch(() => ({
        slides: [],
        promoted: [],
      })),
      // Older servers have no deal endpoint.
      call(api.GET('/deals/today', { params: { query: pincode ? { pincode } : {} } })).catch(
        () => ({ deal: null }),
      ),
    ]);
    return {
      cats: cats.categories,
      schools: schools.schools,
      products: products.items,
      slides: marketing.slides,
      promoted: marketing.promoted,
      deal: deal.deal,
    };
  }, [pincode, pickup]);
  const search = () => {
    if (q.trim()) router.push({ pathname: '/search', params: { q: q.trim() } });
  };
  const first = user?.fullName?.split(' ')[0];

  return (
    <Screen refreshing={home.refreshing} onRefresh={home.refresh}>
      <View className="gap-1">
        <Text className="text-2xl font-extrabold tracking-tight text-ink-900">
          {first ? format(h.hello, { name: first }) : h.helloGuest}
        </Text>
        <Text className="text-sm text-ink-500">{h.tagline}</Text>
      </View>

      <View
        style={shadow}
        className="min-h-12 flex-row items-center gap-2 rounded-2xl bg-surface px-4"
      >
        <Icon name="search" size={18} color={colors.ink[500]} />
        <TextInput
          testID="home-search"
          accessibilityLabel={t.catalog.search}
          placeholder={t.catalog.searchPlaceholder}
          placeholderTextColor="#8a837e"
          value={q}
          onChangeText={setQ}
          returnKeyType="search"
          onSubmitEditing={search}
          onFocus={() => setTyping(true)}
          onBlur={() => setTimeout(() => setTyping(false), 200)}
          className="min-h-12 flex-1 text-base text-ink-900"
        />
      </View>
      {typing ? <SearchSuggest q={q} onPick={() => setTyping(false)} /> : null}

      <LocationChip />
      <PickupBanner />
      {!pincode ? <Notice message={t.location.noLocationBanner} /> : null}

      {home.error ? <ErrorBox message={home.error} onRetry={home.reload} /> : null}
      {home.loading && !home.data ? (
        <>
          <Skeleton className="h-40 w-full rounded-3xl" />
          <GridSkeleton />
        </>
      ) : null}

      {home.data ? (
        <>
          <HeroSlider slides={home.data.slides} />

          <SeasonBanner />

          {home.data.deal ? <DealCard deal={home.data.deal} /> : null}

          <ActionTile
            testID="kit-finder-tile"
            icon="bag-check"
            title={t.discover.finder.cta}
            subtitle={t.discover.finder.intro}
            tone={TILE_TONES[2]}
            onPress={() => router.push('/kit-finder')}
          />
          <ActionTile
            testID="stores-tile"
            icon="storefront"
            title={t.stores.title}
            subtitle={t.stores.intro}
            tone={TILE_TONES[1]}
            onPress={() => router.push('/stores')}
          />

          <RecentlyViewed />

          <View className="flex-row justify-between pt-1">
            <QuickLink
              testID="booklists-banner"
              icon="library"
              label={h.booklists}
              tone={TILE_TONES[0]}
              onPress={() => router.push('/booklists')}
            />
            <QuickLink
              icon="grid"
              label={h.categories}
              tone={TILE_TONES[1]}
              onPress={() => router.push('/categories')}
            />
            <QuickLink
              icon="gift"
              label={h.rewards}
              tone={TILE_TONES[4]}
              onPress={() => router.push(user ? '/rewards' : '/login')}
            />
            <QuickLink
              icon="cube"
              label={h.orders}
              tone={TILE_TONES[3]}
              onPress={() => router.push('/orders')}
            />
          </View>

          {home.data.promoted.length ? (
            <>
              <SectionHeader title={h.promoted} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-3 pb-2 pr-2"
              >
                {home.data.promoted.map((p) => (
                  <ProductCard key={p.id} p={p} width="w-44" sponsor={p.sponsor ?? null} />
                ))}
              </ScrollView>
            </>
          ) : null}

          {home.data.schools.length ? (
            <>
              <SectionHeader title={t.catalog.shopBySchool} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-3 pb-2 pr-2"
              >
                {home.data.schools.map((s, i) => {
                  const tone = TILE_TONES[i % TILE_TONES.length]!;
                  return (
                    <Pressable
                      key={s.id}
                      accessibilityRole="link"
                      onPress={() => router.push(`/school/${s.slug}`)}
                      style={shadow}
                      className="w-56 gap-2 rounded-2xl bg-surface p-4 active:bg-ink-100"
                    >
                      <View
                        style={{ backgroundColor: tone.bg }}
                        className="h-10 w-10 items-center justify-center rounded-xl"
                      >
                        <Icon name="school" size={20} color={tone.fg} />
                      </View>
                      <Text numberOfLines={2} className="text-sm font-bold text-ink-900">
                        {s.name}
                      </Text>
                      <Text className="text-xs text-ink-500">
                        {s.city} · {h.schoolsHint}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          ) : null}

          <SectionHeader
            title={t.catalog.shopByCategory}
            action={h.seeAll}
            onAction={() => router.push('/categories')}
          />
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {home.data.cats.slice(0, 6).map((c, i) => {
              const tone = TILE_TONES[i % TILE_TONES.length]!;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="link"
                  onPress={() => router.push(`/category/${c.slug}`)}
                  style={{ backgroundColor: tone.bg }}
                  className="w-[31.5%] items-center gap-2 rounded-2xl px-2 py-4 active:opacity-80"
                >
                  <Icon name={categoryIcon(c.slug) as IconName} size={28} color={tone.fg} />
                  <Text
                    numberOfLines={2}
                    className="text-center text-xs font-semibold"
                    style={{ color: tone.fg }}
                  >
                    {c.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <SectionHeader title={pickup ? h.popularPickup : h.popular} />
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {home.data.products.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </View>
          {home.data.products.length === 0 ? (
            <Empty icon="search" message={t.catalog.noResults} />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
