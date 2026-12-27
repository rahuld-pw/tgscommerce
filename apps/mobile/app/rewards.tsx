import { formatInr } from '@gk/api-client';
import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { Linking, Share, Text, View } from 'react-native';
import {
  Body,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  H2,
  Loading,
  Muted,
  Notice,
  Screen,
  GradientPanel,
} from '../components/ui';
import { MyPrizes, SpinCard } from '../components/prize-card';
import { api, call, errorText } from '../lib/api';
import { useBrand } from '../lib/brand';
import { format, t } from '../lib/i18n';
import { istDate, pctFromBp } from '../lib/logic';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

const s = t.growth.rewards;

/** Points balance, coupons from points and the invite link for school WhatsApp groups (D-131). */
export default function Rewards() {
  const { user } = useSession();
  const brand = useBrand();
  const r = useLoad(
    async () => (user ? (await call(api.GET('/me/rewards'))).rewards : null),
    [user?.userId],
  );
  const [points, setPoints] = useState('');
  const [busy, setBusy] = useState(false);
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
  const rw = r.data;
  const shareText = rw ? format(s.shareText, { shop: brand.shopName, link: rw.referralUrl }) : '';

  const redeem = async () => {
    const n = Number(points);
    if (!Number.isInteger(n) || n <= 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await call(api.POST('/me/rewards/redeem', { body: { points: n } }));
      setNotice(
        format(s.redeemed, { code: res.coupon.code, amount: formatInr(res.coupon.valuePaise) }),
      );
      setPoints('');
      await r.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: s.title }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {rw ? (
        <>
          <GradientPanel theme="rose">
            <Text className="text-sm text-white/80">{s.balance}</Text>
            <Text testID="points-balance" className="text-4xl font-bold text-white">
              {rw.balance}
            </Text>
            <Text className="text-sm text-white/90">
              {format(s.worth, { amount: formatInr(rw.valuePaise) })}
            </Text>
            <Text className="mt-2 text-xs text-white/80">
              {rw.settings.enabled
                ? format(s.earnRule, { pct: pctFromBp(rw.settings.earnBp) })
                : s.off}
            </Text>
          </GradientPanel>

          <Card testID="loyalty-level">
            <Muted>{s.level}</Muted>
            <Text className="text-2xl font-extrabold text-ink-900">
              {rw.level.level === 'gold' ? '🥇 ' : rw.level.level === 'silver' ? '🥈 ' : '⭐ '}
              {s.levels[rw.level.level]}
            </Text>
            {rw.level.bonusBp > 0 ? (
              <Text className="font-semibold text-emerald-700">
                {format(s.levelBonus, { pct: rw.level.bonusBp / 100 })}
              </Text>
            ) : null}
            <Muted>
              {rw.level.next
                ? format(s.levelNext, {
                    points: rw.level.next.pointsToGo,
                    level: s.levels[rw.level.next.level],
                  })
                : s.levelTop}
            </Muted>
          </Card>

          <Card>
            <H2>{s.birthdays}</H2>
            {rw.birthdayTreats.length === 0 ? (
              <Muted>{s.birthdaysHint}</Muted>
            ) : (
              rw.birthdayTreats.map((b) => (
                <View key={`${b.childName}-${b.year}`} className="flex-row justify-between py-1">
                  <Text className="text-sm text-ink-800">
                    🎂 {format(s.birthdayFor, { name: b.childName, year: b.year })} ·{' '}
                    {formatInr(b.valuePaise)}
                  </Text>
                  <Text className="font-mono text-sm font-semibold">
                    {b.used ? s.used : (b.code ?? '')}
                  </Text>
                </View>
              ))
            )}
          </Card>

          <SpinCard />
          <MyPrizes />

          <Card>
            <H2>{s.refer}</H2>
            <Muted>
              {format(s.referHint, {
                referrer: rw.settings.referrerPoints,
                referee: rw.settings.refereePoints,
              })}
            </Muted>
            <Text
              testID="invite-link"
              selectable
              className="rounded-md bg-ink-100 p-3 text-sm text-ink-900"
            >
              {rw.referralUrl}
            </Text>
            <Button
              title={s.shareWhatsApp}
              onPress={() =>
                void Linking.openURL(`whatsapp://send?text=${encodeURIComponent(shareText)}`).catch(
                  () => Share.share({ message: shareText }),
                )
              }
            />
            <Button
              title={t.mobile.growth.shareOther}
              variant="secondary"
              onPress={() => Share.share({ message: shareText })}
            />
            <Muted>
              {format(s.joined, { n: rw.referrals.joined, rewarded: rw.referrals.rewarded })}
            </Muted>
          </Card>

          {rw.settings.enabled ? (
            <Card>
              <H2>{s.redeem}</H2>
              <Muted>{format(s.redeemHint, { min: rw.settings.minRedeem })}</Muted>
              <Field
                label={s.points}
                keyboardType="number-pad"
                value={points}
                onChangeText={(v) => setPoints(v.replace(/\D/g, ''))}
              />
              {notice ? <Notice tone="success" message={notice} /> : null}
              {error ? <ErrorBox message={error} /> : null}
              <Button
                testID="redeem"
                title={s.redeemButton}
                busy={busy}
                disabled={
                  !points || Number(points) < rw.settings.minRedeem || Number(points) > rw.balance
                }
                onPress={() => void redeem()}
              />
            </Card>
          ) : null}

          {rw.coupons.length ? (
            <Card>
              <H2>{s.coupons}</H2>
              {rw.coupons.map((c) => (
                <View key={c.code} className="flex-row items-center justify-between">
                  <Text selectable className="font-mono text-base font-semibold text-ink-900">
                    {c.code}
                  </Text>
                  <View className="items-end">
                    <Body>{formatInr(c.valuePaise)}</Body>
                    {c.endsAt ? (
                      <Muted>{format(s.validUntil, { date: istDate(c.endsAt) })}</Muted>
                    ) : null}
                  </View>
                </View>
              ))}
            </Card>
          ) : null}

          <Card>
            <H2>{s.history}</H2>
            {rw.history.length === 0 ? <Empty message={s.empty} /> : null}
            {rw.history.map((h) => (
              <View key={h.id} className="flex-row items-center justify-between">
                <View className="flex-1">
                  <Body>
                    {s.kinds[h.kind as keyof typeof s.kinds] ?? h.kind}
                    {h.orderNo ? ` · ${h.orderNo}` : ''}
                  </Body>
                  <Muted>{istDate(h.createdAt)}</Muted>
                </View>
                <Text
                  className={`text-base font-semibold ${h.points >= 0 ? 'text-success' : 'text-danger'}`}
                >
                  {h.points > 0 ? `+${h.points}` : h.points}
                </Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
