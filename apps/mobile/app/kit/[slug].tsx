import { formatInr } from '@gk/api-client';
import { track } from '../../lib/funnel';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { FulfilmentPicker, defaultChoice, type Choice } from '../../components/fulfilment-picker';
import { LocationChip } from '../../components/location-chip';
import { ImageStrip } from '../../components/image-strip';
import { Recommendations } from '../../components/recommendations';
import {
  Button,
  Card,
  ErrorBox,
  H1,
  H2,
  Loading,
  Muted,
  Notice,
  Price,
  Screen,
} from '../../components/ui';
import { api, call, errorText, type Schemas } from '../../lib/api';
import { success } from '../../lib/haptics';
import { format, t } from '../../lib/i18n';
import { useLocation } from '../../lib/location';
import { useLoad } from '../../lib/use-load';
import { refreshCartQuantities } from '../../lib/cart-quantities';

import { rememberViewed } from '../../lib/recent';
import { RecentlyViewed } from '../../components/recently-viewed';
export default function Kit() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { pincode, mode } = useLocation();
  const r = useLoad(
    async () =>
      call(
        api.GET('/kits/{slug}', { params: { path: { slug }, query: pincode ? { pincode } : {} } }),
      ),
    [slug, pincode],
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [quote, setQuote] = useState<Schemas['KitQuote'] | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const kit = r.data?.kit;
  useEffect(() => {
    if (kit) void rememberViewed({ slug: kit.slug, name: kit.name, kit: true });
  }, [kit]);

  // Server prices the selection (never computed here).
  useEffect(() => {
    if (!kit) return;
    if (!removed.length) return setQuote(null);
    let live = true;
    void call(
      api.POST('/kits/{slug}/quote', {
        params: { path: { slug } },
        body: { deselectedComponentIds: removed, ...(pincode ? { pincode } : {}) },
      }),
    )
      .then((q) => live && setQuote(q.quote))
      .catch((e) => live && setMsg({ ok: false, text: errorText(e) }));
    return () => {
      live = false;
    };
  }, [kit, removed, slug, pincode]);

  const availability = (quote?.availability ?? r.data?.availability)?.items.find(
    (i) => i.skuId === kit?.kit.skuId,
  );
  useEffect(() => setChoice(defaultChoice(availability, mode === 'pickup')), [availability, mode]);

  if (r.loading && !r.data) return <Loading />;
  if (r.error || !kit)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );
  const sku = kit.skus[0]!;
  const price = quote?.pricePaise ?? sku.offer?.pricePaise ?? sku.pricePaise;
  const mrp = quote?.mrpPaise ?? sku.mrpPaise;

  const add = async () => {
    if (!choice) return;
    setBusy(true);
    setMsg(null);
    try {
      await call(
        api.POST('/cart/items', {
          body: {
            skuId: kit.kit.skuId,
            quantity: 1,
            fulfilment: choice.fulfilment,
            pickupLocationId: choice.fulfilment === 'pickup' ? choice.locationId : null,
            deselectedComponentIds: removed,
            seenPricePaise: price,
          },
        }),
      );
      success();
      track('cart');
      setMsg({ ok: true, text: t.mobile.product.added });
      void refreshCartQuantities();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: t.catalog.schoolKits }} />
      <ImageStrip images={kit.images} />
      <H1>{kit.name}</H1>
      {kit.kit.school ? (
        <Muted>{format(t.catalog.forSchool, { school: kit.kit.school.name })}</Muted>
      ) : null}
      <Price paise={price} mrpPaise={mrp} label={quote?.offer?.label ?? sku.offer?.label} />
      {quote?.deselectionCreditPaise ? (
        <Muted>
          {format(t.catalog.credit, { amount: formatInr(quote.deselectionCreditPaise) })}
        </Muted>
      ) : null}
      <Card>
        <H2>{t.catalog.kitContents}</H2>
        {kit.kit.components.length === 0 ? (
          // A packed kit (D-124): one boxed item with a plain list of what is inside.
          <>
            <Muted>{t.catalog.packedKit}</Muted>
            {kit.kit.contents.map((line, i) => (
              <View key={i} className="flex-row items-center gap-3 py-2">
                <Text className="text-lg">✓</Text>
                <Text className="flex-1 text-sm text-ink-900">{line}</Text>
              </View>
            ))}
          </>
        ) : kit.kit.components.some((c) => c.optional) ? (
          <Muted>{t.catalog.removeHint}</Muted>
        ) : null}
        {kit.kit.components.map((c) => {
          const on = !removed.includes(c.componentSkuId);
          return (
            <Pressable
              key={c.componentSkuId}
              disabled={!c.optional}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: !c.optional }}
              onPress={() =>
                setRemoved(
                  on
                    ? [...removed, c.componentSkuId]
                    : removed.filter((x) => x !== c.componentSkuId),
                )
              }
              className="flex-row items-center gap-3 py-2"
            >
              <Text className="text-lg">{on ? '☑' : '☐'}</Text>
              <View className="flex-1">
                <Text className={`text-sm ${on ? 'text-ink-900' : 'text-ink-500 line-through'}`}>
                  {c.productName} {c.skuTitle !== c.productName ? `· ${c.skuTitle}` : ''}
                </Text>
                <Muted>
                  {format(t.catalog.qty, { n: c.quantity })}
                  {c.optional ? ` · ${t.catalog.optional}` : ''}
                </Muted>
              </View>
            </Pressable>
          );
        })}
      </Card>
      <Card>
        <H2>{t.catalog.howToGet}</H2>
        <LocationChip />
        <FulfilmentPicker
          availability={availability}
          value={choice}
          onChange={setChoice}
          pincode={pincode}
        />
      </Card>
      {msg ? (
        msg.ok ? (
          <Notice tone="success" message={msg.text} />
        ) : (
          <ErrorBox message={msg.text} />
        )
      ) : null}
      <Button
        testID="add-to-cart"
        title={t.catalog.addToCart}
        icon="bag-add"
        busy={busy}
        disabled={!choice}
        onPress={() => add()}
      />
      {msg?.ok ? (
        <Button title={t.cart.viewCart} variant="secondary" onPress={() => router.push('/cart')} />
      ) : null}
      <Recommendations slug={slug} pincode={pincode} categoryName={kit.category.name} />
      <RecentlyViewed exclude={kit.slug} />
    </Screen>
  );
}
