import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { ErrorBox, Icon, Loading, Screen, shadow, type IconName } from '../../components/ui';
import { api, call, type Schemas } from '../../lib/api';
import { tap } from '../../lib/haptics';
import { categoryIcon } from '../../lib/logic';
import { TILE_TONES } from '../../lib/themes';
import { useLoad } from '../../lib/use-load';

type Node = Schemas['CategoryNode'];

function TopCategory({ c, i }: { c: Node; i: number }) {
  const tone = TILE_TONES[i % TILE_TONES.length]!;
  const go = (slug: string) => {
    tap();
    router.push(`/category/${slug}`);
  };
  return (
    <View style={shadow} className="gap-3 rounded-2xl bg-surface p-3">
      <Pressable
        accessibilityRole="link"
        onPress={() => go(c.slug)}
        className="flex-row items-center gap-3 active:opacity-70"
      >
        <View
          style={{ backgroundColor: tone.bg }}
          className="h-12 w-12 items-center justify-center rounded-xl"
        >
          <Icon name={categoryIcon(c.slug) as IconName} size={24} color={tone.fg} />
        </View>
        <Text className="flex-1 text-base font-bold text-ink-900">{c.name}</Text>
        <Icon name="chevron-forward" size={18} />
      </Pressable>
      {c.children.length ? (
        <View className="flex-row flex-wrap gap-2">
          {c.children.map((ch) => (
            <Pressable
              key={ch.id}
              accessibilityRole="link"
              onPress={() => go(ch.slug)}
              style={{ backgroundColor: tone.bg }}
              className="rounded-full px-3 py-1.5 active:opacity-70"
            >
              <Text className="text-xs font-semibold" style={{ color: tone.fg }}>
                {ch.name}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function Categories() {
  const r = useLoad(async () => (await call(api.GET('/categories'))).categories, []);
  if (r.loading && !r.data) return <Loading />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.map((c, i) => (
        <TopCategory key={c.id} c={c} i={i} />
      ))}
    </Screen>
  );
}
