import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  Badge,
  Body,
  Button,
  Card,
  Empty,
  ErrorBox,
  H2,
  Loading,
  Muted,
  Notice,
  Screen,
} from '../components/ui';
import { api, call, errorText, type Schemas } from '../lib/api';
import { refreshCartQuantities } from '../lib/cart-quantities';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { gradeLabel, istDate } from '../lib/logic';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

type Preorder = Schemas['Preorder'];
const s = t.growth.preorders;
const tone = (st: Preorder['status']) =>
  st === 'notified'
    ? 'success'
    : st === 'cancelled'
      ? 'neutral'
      : st === 'converted'
        ? 'info'
        : 'warning';

/** Booklist pre-orders (D-128): waiting for stock, then one tap into the cart. */
export default function Preorders() {
  const { user } = useSession();
  const { pincode, mode } = useLocation();
  const r = useLoad(
    async () => (user ? (await call(api.GET('/me/preorders'))).preorders : null),
    [user?.userId],
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user)
    return (
      <Screen>
        <Stack.Screen options={{ title: s.title }} />
        <Muted>{t.mobile.account.guest}</Muted>
        <Button title={t.nav.login} onPress={() => router.push('/login')} />
      </Screen>
    );
  if (r.loading && !r.data) return <Loading />;

  const run = async (p: Preorder, fn: () => Promise<string>) => {
    setBusy(p.id);
    setError(null);
    setNotice(null);
    try {
      setNotice(await fn());
      await r.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const toCart = (p: Preorder) =>
    run(p, async () => {
      if (!pincode) {
        router.push('/location');
        return t.growth.booklists.chooseLocation;
      }
      const res = await call(
        api.POST('/booklists/{id}/cart', {
          params: { path: { id: p.booklistId } },
          body: {
            skuIds: p.items.map((i) => i.skuId),
            pincode,
            ...(mode === 'pickup' ? { prefer: 'pickup' as const } : {}),
            preorderId: p.id,
          },
        }),
      );
      void refreshCartQuantities();
      return format(t.growth.booklists.added, { n: res.added });
    });
  const cancel = (p: Preorder) =>
    run(p, async () => {
      await call(api.DELETE('/me/preorders/{id}', { params: { path: { id: p.id } } }));
      return s.cancelled;
    });

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: s.title }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {notice ? <Notice tone="success" message={notice} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {r.data && r.data.length === 0 ? (
        <>
          <Empty message={s.empty} />
          <Button title={t.growth.booklists.shopTitle} onPress={() => router.push('/booklists')} />
        </>
      ) : null}
      {r.data?.map((p) => (
        <Card key={p.id} testID="preorder">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <H2>{p.booklistTitle}</H2>
              <Muted>
                {[p.schoolName, gradeLabel(p.grade), p.studentName].filter(Boolean).join(' · ')}
              </Muted>
            </View>
            <Badge tone={tone(p.status)} label={s.statuses[p.status]} />
          </View>
          {p.items.slice(0, 6).map((i) => (
            <Body key={i.skuId}>
              {i.title} × {i.quantity}
            </Body>
          ))}
          {p.items.length > 6 ? <Muted>+{p.items.length - 6}</Muted> : null}
          <Muted>{istDate(p.createdAt)}</Muted>
          {p.status === 'notified' ? (
            <Button title={s.addToCart} busy={busy === p.id} onPress={() => void toCart(p)} />
          ) : null}
          {p.status === 'open' || p.status === 'notified' ? (
            <Button
              title={s.cancel}
              variant="ghost"
              disabled={busy === p.id}
              onPress={() => void cancel(p)}
            />
          ) : null}
        </Card>
      ))}
    </Screen>
  );
}
