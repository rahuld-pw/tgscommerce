import { formatInr } from '@gk/api-client';
import { Link, router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Empty, ErrorBox, Loading, Muted, Screen } from '../../components/ui';
import { api, call } from '../../lib/api';
import { format, t } from '../../lib/i18n';
import { istDateTime } from '../../lib/logic';
import { useSession } from '../../lib/session';
import { useLoad, useReloadOnFocus } from '../../lib/use-load';

export default function Orders() {
  const { user } = useSession();
  const r = useLoad(async () => (user ? (await call(api.GET('/orders'))).orders : []), [user]);
  useReloadOnFocus(r.reload);
  if (!user)
    return (
      <Screen>
        <Empty message={t.mobile.login.intro} />
        <Button title={t.nav.login} onPress={() => router.push('/login')} />
      </Screen>
    );
  if (r.loading && !r.data) return <Loading />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.length === 0 ? <Empty message={t.orders.none} /> : null}
      {r.data?.map((o) => (
        <Link key={o.id} href={`/orders/${o.orderNo}`} asChild>
          <Pressable
            testID="order-row"
            className="gap-1 rounded-lg border border-ink-300 bg-surface p-4"
          >
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-semibold text-ink-900">
                {format(t.orders.orderNo, { no: o.orderNo })}
              </Text>
              <Badge
                label={t.orders.status[o.status]}
                tone={o.status === 'cancelled' ? 'danger' : 'info'}
              />
            </View>
            <Muted>
              {format(t.orders.placedOn, { date: istDateTime(o.placedAt) })} ·{' '}
              {format(t.orders.items, { n: o.itemCount })} · {formatInr(o.totalPaise)}
            </Muted>
          </Pressable>
        </Link>
      ))}
    </Screen>
  );
}
