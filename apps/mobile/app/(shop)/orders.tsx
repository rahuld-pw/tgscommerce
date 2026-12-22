import { formatInr } from '@gk/api-client';
import { Link, router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { colors } from '@gk/ui-tokens';
import {
  Badge,
  Button,
  Empty,
  ErrorBox,
  Icon,
  Loading,
  Muted,
  Screen,
  shadow,
} from '../../components/ui';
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
        <Empty icon="receipt-outline" message={t.mobile.login.intro} />
        <Button title={t.nav.login} icon="log-in-outline" onPress={() => router.push('/login')} />
      </Screen>
    );
  if (r.loading && !r.data) return <Loading />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.length === 0 ? (
        <>
          <Empty icon="bag-handle-outline" message={t.orders.none} />
          <Button
            title={t.mobile.tabs.shop}
            icon="storefront-outline"
            onPress={() => router.push('/')}
          />
        </>
      ) : null}
      {r.data?.map((o) => (
        <Link key={o.id} href={`/orders/${o.orderNo}`} asChild>
          <Pressable
            testID="order-row"
            style={shadow}
            className="flex-row items-center gap-3 rounded-2xl bg-surface p-4 active:bg-ink-100"
          >
            <View
              className={`h-11 w-11 items-center justify-center rounded-xl ${
                o.status === 'cancelled'
                  ? 'bg-red-50'
                  : o.status === 'delivered'
                    ? 'bg-green-50'
                    : 'bg-brand-50'
              }`}
            >
              <Icon
                name={
                  o.status === 'cancelled'
                    ? 'close-circle'
                    : o.status === 'delivered'
                      ? 'checkmark-done'
                      : 'cube'
                }
                size={22}
                color={
                  o.status === 'cancelled'
                    ? colors.danger
                    : o.status === 'delivered'
                      ? colors.success
                      : colors.brand[600]
                }
              />
            </View>
            <View className="flex-1 gap-1">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="flex-1 text-base font-bold text-ink-900">
                  {format(t.orders.orderNo, { no: o.orderNo })}
                </Text>
                <Badge
                  label={t.orders.status[o.status]}
                  tone={
                    o.status === 'cancelled'
                      ? 'danger'
                      : o.status === 'delivered'
                        ? 'success'
                        : 'info'
                  }
                />
              </View>
              <Muted>
                {format(t.orders.placedOn, { date: istDateTime(o.placedAt) })} ·{' '}
                {format(t.orders.items, { n: o.itemCount })} · {formatInr(o.totalPaise)}
              </Muted>
            </View>
          </Pressable>
        </Link>
      ))}
    </Screen>
  );
}
