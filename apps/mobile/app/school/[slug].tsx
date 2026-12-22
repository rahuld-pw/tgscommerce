import { gradeLabel } from '../../lib/logic';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ProductCard } from '../../components/product-card';
import {
  Button,
  Chips,
  Empty,
  ErrorBox,
  H1,
  H2,
  Loading,
  Muted,
  Screen,
} from '../../components/ui';
import { api, call } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useLocation } from '../../lib/location';
import { useLoad } from '../../lib/use-load';

export default function School() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { pincode } = useLocation();
  const [grade, setGrade] = useState<number | null>(null);
  const r = useLoad(
    async () =>
      call(
        api.GET('/schools/{slug}', {
          params: {
            path: { slug },
            query: { ...(grade != null ? { grade } : {}), ...(pincode ? { pincode } : {}) },
          },
        }),
      ),
    [slug, grade, pincode],
  );
  if (r.loading && !r.data) return <Loading />;
  const page = r.data;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: page?.school.name ?? t.catalog.schools }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {page ? (
        <>
          <H1>{page.school.name}</H1>
          <Muted>
            {page.school.city}
            {page.school.board ? ` · ${page.school.board}` : ''}
          </Muted>
          <Button
            title={t.growth.booklists.shopTitle}
            variant="secondary"
            onPress={() => router.push(`/booklists?school=${page.school.slug}`)}
          />
          <H2>{t.catalog.selectClass}</H2>
          <Chips
            options={page.grades.map((g) => ({ value: String(g), label: gradeLabel(g) }))}
            value={String(page.grade ?? grade ?? '')}
            onChange={(v) => setGrade(Number(v))}
          />
          <H2>{t.catalog.recommendedKit}</H2>
          {page.kits.length === 0 ? <Empty message={t.catalog.noKitForClass} /> : null}
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {page.kits.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </View>
          <H2>{t.catalog.booklist}</H2>
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {page.booklist.map((p) => (
              <ProductCard key={p.id} p={p} />
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  );
}
