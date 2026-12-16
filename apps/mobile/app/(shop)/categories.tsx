import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { ErrorBox, Loading, Screen } from '../../components/ui';
import { api, call, type Schemas } from '../../lib/api';
import { useLoad } from '../../lib/use-load';

function Node({ c, depth }: { c: Schemas['CategoryNode']; depth: number }) {
  return (
    <View>
      <Link href={`/category/${c.slug}`} asChild>
        <Pressable
          className="border-b border-ink-100 bg-surface py-3"
          style={{ paddingLeft: 16 + depth * 16 }}
        >
          <Text className={depth ? 'text-sm text-ink-700' : 'text-base font-semibold text-ink-900'}>
            {c.name}
          </Text>
        </Pressable>
      </Link>
      {c.children.map((ch) => (
        <Node key={ch.id} c={ch} depth={depth + 1} />
      ))}
    </View>
  );
}

export default function Categories() {
  const r = useLoad(async () => (await call(api.GET('/categories'))).categories, []);
  if (r.loading && !r.data) return <Loading />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      <View className="overflow-hidden rounded-lg">
        {r.data?.map((c) => (
          <Node key={c.id} c={c} depth={0} />
        ))}
      </View>
    </Screen>
  );
}
