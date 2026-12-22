import { formatInr } from '@gk/api-client';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Share, Text, View } from 'react-native';
import {
  Badge,
  Body,
  Button,
  Card,
  Chips,
  ErrorBox,
  Field,
  H2,
  Loading,
  Muted,
  Notice,
  Screen,
  GradientPanel,
} from '../../components/ui';
import { api, call, errorText, type Schemas } from '../../lib/api';
import { refreshCartQuantities } from '../../lib/cart-quantities';
import { API_BASE_URL } from '../../lib/config';
import { format, t } from '../../lib/i18n';
import { useLocation } from '../../lib/location';
import {
  defaultBooklistPicks,
  gradeLabel,
  istDate,
  pctFromBp,
  pickedTotalPaise,
} from '../../lib/logic';
import { useBrand } from '../../lib/brand';
import { useSession } from '../../lib/session';
import { useLoad } from '../../lib/use-load';

type Line = Schemas['BooklistDetail']['lines'][number];
const s = t.growth.booklists;

function LineRow({ line, on, toggle }: { line: Line; on: boolean; toggle: () => void }) {
  const out = line.available === false;
  return (
    <Pressable
      testID="booklist-line"
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      onPress={toggle}
      className={`flex-row items-start gap-3 rounded-2xl border p-3 ${
        on ? 'border-brand-600 bg-brand-50' : 'border-ink-300 bg-surface'
      }`}
    >
      <View
        className={`mt-0.5 h-6 w-6 items-center justify-center rounded-md border ${
          on ? 'border-brand-600 bg-brand-600' : 'border-ink-300 bg-surface'
        }`}
      >
        {on ? <Text className="text-sm font-bold text-white">✓</Text> : null}
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-sm font-semibold text-ink-900">
          {line.productName}
          {line.quantity > 1 ? ` × ${line.quantity}` : ''}
        </Text>
        <Muted>
          {line.title}
          {line.note ? ` · ${line.note}` : ''}
        </Muted>
        <View className="flex-row flex-wrap gap-1">
          <Badge
            tone={line.optional ? 'neutral' : 'info'}
            label={line.optional ? s.optional : s.required}
          />
          {line.offerLabel ? <Badge tone="brand" label={line.offerLabel} /> : null}
          {out ? <Badge tone="warning" label={s.unavailable} /> : null}
          {line.pickupAvailable ? <Badge tone="success" label={s.pickupHere} /> : null}
        </View>
      </View>
      <View className="items-end">
        <Text className="text-sm font-semibold text-ink-900">
          {formatInr(line.pricePaise * line.quantity)}
        </Text>
        {line.mrpPaise > line.pricePaise ? (
          <Text className="text-xs text-ink-500 line-through">
            {formatInr(line.mrpPaise * line.quantity)}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export default function BooklistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { pincode, mode } = useLocation();
  const { user } = useSession();
  const brand = useBrand();
  const r = useLoad(
    () =>
      call(
        api.GET('/booklists/{id}', {
          params: { path: { id }, query: pincode ? { pincode } : {} },
        }),
      ),
    [id, pincode],
  );
  const kids = useLoad(
    async () => (user ? (await call(api.GET('/me/children'))).children : []),
    [user?.userId],
  );
  const list = r.data?.booklist;
  const [picked, setPicked] = useState<string[] | null>(null);
  const [child, setChild] = useState('');
  const [labelName, setLabelName] = useState('');
  const [busy, setBusy] = useState<'cart' | 'preorder' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (list && picked === null) setPicked(defaultBooklistPicks(list.lines));
  }, [list, picked]);
  useEffect(() => {
    const k = kids.data?.find((c) => c.id === child);
    if (k && !labelName) setLabelName(k.name);
  }, [child, kids.data, labelName]);

  if (r.loading && !r.data) return <Loading />;
  const picks = picked ?? [];
  const toggle = (skuId: string) =>
    setPicked(picks.includes(skuId) ? picks.filter((x) => x !== skuId) : [...picks, skuId]);
  const hasPersonalised = !!list?.lines.some((l) => l.personalised && picks.includes(l.skuId));

  const addToCart = async () => {
    if (!list || !pincode) return;
    setBusy('cart');
    setError(null);
    setNotice(null);
    try {
      const res = await call(
        api.POST('/booklists/{id}/cart', {
          params: { path: { id } },
          body: {
            skuIds: picks,
            pincode,
            ...(mode === 'pickup' ? { prefer: 'pickup' as const } : {}),
            personalisation: hasPersonalised && labelName.trim() ? labelName.trim() : null,
          },
        }),
      );
      void refreshCartQuantities();
      setNotice(
        [
          format(s.added, { n: res.added }),
          res.missing.length ? format(s.missing, { n: res.missing.length }) : '',
        ]
          .filter(Boolean)
          .join(' '),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const preorder = async () => {
    if (!user) return router.push('/login');
    setBusy('preorder');
    setError(null);
    setNotice(null);
    try {
      await call(
        api.POST('/booklists/{id}/preorder', {
          params: { path: { id } },
          body: { skuIds: picks, studentId: child || null },
        }),
      );
      setNotice(s.preorderDone);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const share = () => {
    if (!list) return;
    void Share.share({
      message: format(s.shareText, {
        title: list.title,
        school: list.schoolName,
        shop: brand.shopName,
        link: `${API_BASE_URL}/booklists/${list.id}`,
      }),
    });
  };

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: list?.title ?? s.shopTitle }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {list ? (
        <>
          <GradientPanel theme="brand">
            <Text className="text-sm text-white/80">
              {list.schoolName} · {list.academicYear}
            </Text>
            <Text className="text-2xl font-bold text-white">
              {format(s.forClass, { grade: gradeLabel(list.grade) })}
            </Text>
            {list.earlyBirdBp && list.earlyBirdUntil ? (
              <Text className="self-start rounded-full bg-white/20 px-3 py-1 text-xs font-semibold text-white">
                {format(s.earlyBird, {
                  pct: pctFromBp(list.earlyBirdBp),
                  date: istDate(list.earlyBirdUntil),
                })}
              </Text>
            ) : null}
          </GradientPanel>
          {list.notes ? <Body>{list.notes}</Body> : null}
          {!pincode ? (
            <Card>
              <Muted>{s.chooseLocation}</Muted>
              <Button
                title={t.location.title}
                variant="secondary"
                onPress={() => router.push('/location')}
              />
            </Card>
          ) : null}
          <View className="flex-row items-center justify-between">
            <H2>{s.items}</H2>
            <Button
              title={s.selectAll}
              variant="ghost"
              onPress={() => setPicked(list.lines.map((l) => l.skuId))}
            />
          </View>
          <View testID="booklist-lines" className="gap-2">
            {list.lines.map((l) => (
              <LineRow
                key={l.skuId}
                line={l}
                on={picks.includes(l.skuId)}
                toggle={() => toggle(l.skuId)}
              />
            ))}
          </View>
          {user && (kids.data?.length ?? 0) > 0 ? (
            <Card>
              <H2>{s.forChild}</H2>
              <Chips
                options={[
                  { value: '', label: s.noChild },
                  ...kids.data!.map((c) => ({ value: c.id, label: c.name })),
                ]}
                value={child}
                onChange={setChild}
              />
            </Card>
          ) : null}
          {hasPersonalised ? (
            <Field
              label={s.labelName}
              hint={s.labelNameHint}
              value={labelName}
              maxLength={60}
              onChangeText={setLabelName}
            />
          ) : null}
          <Card testID="booklist-total">
            <View className="flex-row justify-between">
              <Muted>{s.requiredTotal}</Muted>
              <Body>{formatInr(list.requiredTotalPaise)}</Body>
            </View>
            <View className="flex-row justify-between">
              <H2>{s.addSelected}</H2>
              <H2>{formatInr(pickedTotalPaise(list.lines, picks))}</H2>
            </View>
          </Card>
          {notice ? <Notice tone="success" message={notice} /> : null}
          {error ? <ErrorBox message={error} /> : null}
          <Button
            testID="booklist-add"
            title={s.addSelected}
            busy={busy === 'cart'}
            disabled={!pincode || picks.length === 0}
            onPress={() => void addToCart()}
          />
          {notice && busy === null ? (
            <Button title={t.cart.title} variant="secondary" onPress={() => router.push('/cart')} />
          ) : null}
          {list.preorderOpen ? (
            <Card>
              <H2>{s.preorder}</H2>
              <Muted>{s.preorderHint}</Muted>
              <Button
                testID="booklist-preorder"
                title={user ? s.preorder : t.nav.login}
                variant="secondary"
                busy={busy === 'preorder'}
                disabled={picks.length === 0}
                onPress={() => void preorder()}
              />
            </Card>
          ) : null}
          <Button title={s.share} variant="ghost" onPress={share} />
        </>
      ) : null}
    </Screen>
  );
}
