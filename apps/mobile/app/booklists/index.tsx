import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Badge, Empty, ErrorBox, H1, Loading, Muted, Screen } from '../../components/ui';
import { api, call } from '../../lib/api';
import { format, t } from '../../lib/i18n';
import { gradeLabel, istDate, pctFromBp } from '../../lib/logic';
import { useLoad } from '../../lib/use-load';

/** Published school booklists (D-128); `?school=<slug>` narrows to one school. */
export default function Booklists() {
  const { school } = useLocalSearchParams<{ school?: string }>();
  const r = useLoad(
    () => call(api.GET('/booklists', { params: { query: school ? { school } : {} } })),
    [school],
  );
  if (r.loading && !r.data) return <Loading />;
  const lists = r.data?.booklists ?? [];
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: t.growth.booklists.shopTitle }} />
      <H1>{t.growth.booklists.shopTitle}</H1>
      <Muted>{t.growth.booklists.shopIntro}</Muted>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data && lists.length === 0 ? <Empty message={t.growth.booklists.noneShop} /> : null}
      {lists.map((b) => (
        <Pressable
          key={b.id}
          testID="booklist-card"
          accessibilityRole="link"
          onPress={() => router.push(`/booklists/${b.id}`)}
          className="flex-row items-center gap-3 rounded-xl border border-ink-300 bg-surface p-4 active:bg-ink-100"
        >
          <View className="h-14 w-14 items-center justify-center rounded-xl bg-brand-600">
            <Text className="text-2xl font-bold text-white">{b.grade > 0 ? b.grade : '★'}</Text>
          </View>
          <View className="flex-1 gap-1">
            <Text className="text-base font-semibold text-ink-900">
              {format(t.growth.booklists.forClass, { grade: gradeLabel(b.grade) })}
            </Text>
            <Muted>
              {b.schoolName} · {b.academicYear} ·{' '}
              {format(t.growth.booklists.itemsCount, { n: b.itemCount })}
            </Muted>
            {b.earlyBirdBp && b.earlyBirdUntil ? (
              <Badge
                tone="brand"
                label={format(t.growth.booklists.earlyBird, {
                  pct: pctFromBp(b.earlyBirdBp),
                  date: istDate(b.earlyBirdUntil),
                })}
              />
            ) : null}
          </View>
          <Text className="text-xl text-ink-500">›</Text>
        </Pressable>
      ))}
    </Screen>
  );
}
