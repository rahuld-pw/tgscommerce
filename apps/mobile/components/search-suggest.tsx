import { formatInr } from '@gk/api-client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, call, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { Icon, shadow } from './ui';

const S = t.discover.search;

/** Suggestions while typing in the home search box (D-187); prices come from the server. */
export function SearchSuggest({ q, onPick }: { q: string; onPick: () => void }) {
  const { pincode } = useLocation();
  const [data, setData] = useState<Schemas['SearchSuggestions'] | null>(null);
  const query = q.trim();

  useEffect(() => {
    let live = true;
    const h = setTimeout(
      () =>
        void call(
          api.GET('/search/suggest', {
            params: { query: { q: query, ...(pincode ? { pincode } : {}) } },
          }),
        )
          .then((d) => live && setData(d))
          .catch(() => undefined),
      query.length < 2 ? 0 : 220,
    );
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [query, pincode]);

  if (!data) return null;
  const go = (path: string) => {
    onPick();
    router.push(path as never);
  };
  const empty = query.length >= 2 && !data.products.length && !data.categories.length;
  return (
    <View style={shadow} className="gap-1 rounded-2xl bg-surface p-2" testID="search-suggestions">
      {query.length < 2 && data.popular.length ? (
        <>
          <Text className="px-2 pt-1 text-xs font-semibold uppercase text-ink-500">
            {S.popular}
          </Text>
          <View className="flex-row flex-wrap gap-2 p-2">
            {data.popular.map((p) => (
              <Pressable
                key={p}
                onPress={() => go(`/search?q=${encodeURIComponent(p)}`)}
                className="flex-row items-center gap-1 rounded-full bg-brand-50 px-3 py-1.5 active:opacity-70"
              >
                <Icon name="flame" size={14} color="#c2570c" />
                <Text className="text-sm font-semibold text-brand-800">{p}</Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
      {data.products.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => go(p.type === 'kit' ? `/kit/${p.slug}` : `/product/${p.slug}`)}
          className="flex-row items-center gap-3 rounded-xl px-2 py-2 active:bg-ink-100"
        >
          <Icon name="pricetag-outline" size={18} color="#8a837e" />
          <Text numberOfLines={1} className="flex-1 text-sm text-ink-900">
            {p.name}
          </Text>
          <Text className="text-sm font-bold text-ink-900">
            {formatInr(p.offer?.pricePaise ?? p.pricePaise)}
          </Text>
        </Pressable>
      ))}
      {data.categories.map((c) => (
        <Pressable
          key={c.slug}
          onPress={() => go(`/category/${c.slug}`)}
          className="flex-row items-center gap-3 rounded-xl px-2 py-2 active:bg-ink-100"
        >
          <Icon name="grid-outline" size={18} color="#8a837e" />
          <Text className="flex-1 text-sm text-ink-900">{c.name}</Text>
        </Pressable>
      ))}
      {data.schools.map((c) => (
        <Pressable
          key={c.slug}
          onPress={() => go(`/school/${c.slug}`)}
          className="flex-row items-center gap-3 rounded-xl px-2 py-2 active:bg-ink-100"
        >
          <Icon name="school-outline" size={18} color="#8a837e" />
          <Text className="flex-1 text-sm text-ink-900">{c.name}</Text>
        </Pressable>
      ))}
      {empty ? (
        <Text className="p-2 text-sm text-ink-500">{format(S.nothing, { q: query })}</Text>
      ) : null}
      {query.length >= 2 ? (
        <Pressable
          onPress={() => go(`/search?q=${encodeURIComponent(query)}`)}
          className="rounded-xl px-2 py-2 active:bg-ink-100"
        >
          <Text className="text-sm font-semibold text-brand-700">
            {format(S.seeAll, { q: query })}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
