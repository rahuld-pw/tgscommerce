import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Switch, Text, View } from 'react-native';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Muted,
  Screen,
} from '../../../components/ui';
import { api, call } from '../../../lib/api';
import { format, t } from '../../../lib/i18n';
import { useLoad } from '../../../lib/use-load';

export default function Stock() {
  const { loc } = useLocalSearchParams<{ loc: string }>();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [low, setLow] = useState(false);
  const [page, setPage] = useState(1);
  const r = useLoad(
    async () =>
      call(
        api.GET('/staff/locations/{locationId}/stock', {
          params: {
            path: { locationId: loc },
            query: {
              page,
              ...(search ? { q: search } : {}),
              ...(low ? { low: '1' as const } : {}),
            },
          },
        }),
      ),
    [loc, search, low, page],
  );
  const pages = r.data ? Math.max(1, Math.ceil(r.data.total / r.data.pageSize)) : 1;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Field
        label={t.mobile.store.stockSearch}
        value={q}
        onChangeText={setQ}
        autoCapitalize="characters"
        returnKeyType="search"
        onSubmitEditing={() => {
          setPage(1);
          setSearch(q.trim());
        }}
      />
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-ink-700">{t.mobile.store.lowOnly}</Text>
        <Switch
          value={low}
          onValueChange={(v) => {
            setPage(1);
            setLow(v);
          }}
        />
      </View>
      {r.loading && !r.data ? <Loading /> : null}
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.rows.length === 0 ? <Empty message={t.fulfilment.none} /> : null}
      {r.data?.rows.map((s) => (
        <Card key={s.skuId} testID="stock-row">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 text-base font-semibold text-ink-900">{s.skuCode}</Text>
            {s.low ? <Badge label={t.mobile.store.low} tone="warning" /> : null}
          </View>
          <Muted>
            {s.productName}
            {s.title !== s.productName ? ` · ${s.title}` : ''}
          </Muted>
          <Text className="text-sm text-ink-900">
            {format(t.mobile.store.stockLine, {
              onHand: s.onHand,
              reserved: s.reserved,
              available: s.available,
            })}
          </Text>
          {s.inTransitIn ? (
            <Muted>{format(t.mobile.store.inTransit, { n: s.inTransitIn })}</Muted>
          ) : null}
        </Card>
      ))}
      {r.data && pages > 1 ? (
        <View className="flex-row items-center justify-between gap-2">
          <Button
            title={t.catalog.previous}
            variant="secondary"
            disabled={page <= 1}
            onPress={() => setPage(page - 1)}
          />
          <Muted>{format(t.catalog.page, { page, pages })}</Muted>
          <Button
            title={t.catalog.next}
            variant="secondary"
            disabled={page >= pages}
            onPress={() => setPage(page + 1)}
          />
        </View>
      ) : null}
    </Screen>
  );
}
