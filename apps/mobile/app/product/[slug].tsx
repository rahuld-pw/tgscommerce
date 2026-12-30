import { Stack, router, useLocalSearchParams } from 'expo-router';
import { track } from '../../lib/funnel';
import { useEffect, useMemo, useState } from 'react';
import { colors } from '@gk/ui-tokens';
import { Image, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { FulfilmentPicker, defaultChoice, type Choice } from '../../components/fulfilment-picker';
import { LocationChip } from '../../components/location-chip';
import { Recommendations } from '../../components/recommendations';
import { SizeGuide } from '../../components/size-guide';
import { StockAlert } from '../../components/stock-alert';
import { Reviews, Stars } from '../../components/reviews';
import { WishlistHeart } from '../../components/wishlist-heart';
import {
  Body,
  Button,
  Card,
  Chips,
  ErrorBox,
  H1,
  H2,
  Loading,
  Muted,
  Notice,
  Price,
  Row,
  Screen,
  Icon,
  shadow,
} from '../../components/ui';
import { api, call, errorText } from '../../lib/api';
import { mediaUrl } from '../../lib/config';
import { success } from '../../lib/haptics';
import { t } from '../../lib/i18n';
import { factRows } from '../../lib/facts';
import { useLocation } from '../../lib/location';
import { useLoad } from '../../lib/use-load';
import { refreshCartQuantities } from '../../lib/cart-quantities';
import { rememberViewed } from '../../lib/recent';
import { RecentlyViewed } from '../../components/recently-viewed';

export default function Product() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { pincode, mode } = useLocation();
  const { width } = useWindowDimensions();
  const r = useLoad(
    async () =>
      call(
        api.GET('/products/{slug}', {
          params: { path: { slug }, query: pincode ? { pincode } : {} },
        }),
      ),
    [slug, pincode],
  );
  const [opts, setOpts] = useState<Record<string, string>>({});
  const [choice, setChoice] = useState<Choice | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const product = r.data?.product;
  useEffect(() => {
    if (product && !product.kitOnly)
      void rememberViewed({ slug: product.slug, name: product.name, kit: false });
  }, [product]);
  const sku = useMemo(() => {
    if (!product) return null;
    return (
      product.skus.find((s) => Object.entries(opts).every(([k, v]) => s.options[k] === v)) ??
      product.skus[0] ??
      null
    );
  }, [product, opts]);
  const availability = r.data?.availability?.items.find((i) => i.skuId === sku?.id);
  useEffect(() => setChoice(defaultChoice(availability, mode === 'pickup')), [availability, mode]);
  useEffect(() => track('product'), []);

  if (r.loading && !r.data) return <Loading />;
  if (r.error || !product || !sku)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );

  const add = async () => {
    if (!choice) return;
    setBusy(true);
    setMsg(null);
    try {
      await call(
        api.POST('/cart/items', {
          body: {
            skuId: sku.id,
            quantity: 1,
            fulfilment: choice.fulfilment,
            pickupLocationId: choice.fulfilment === 'pickup' ? choice.locationId : null,
            deselectedComponentIds: [],
            seenPricePaise: sku.offer?.pricePaise ?? sku.pricePaise,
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
      <Stack.Screen options={{ title: product.category.name }} />
      {product.images.length ? (
        <View className="overflow-hidden rounded-3xl bg-surface" style={shadow}>
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
            {product.images.map((im) => (
              <Image
                key={im.key}
                accessibilityLabel={im.alt}
                source={{ uri: mediaUrl(im.key)! }}
                style={{ width: width - 32 }}
                className="h-72"
                resizeMode="contain"
              />
            ))}
          </ScrollView>
        </View>
      ) : (
        <View className="h-48 items-center justify-center rounded-3xl bg-brand-50">
          <Icon name="book" size={64} color={colors.brand[300]} />
        </View>
      )}
      <H1>{product.name}</H1>
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        {product.rating ? (
          <View className="flex-row items-center gap-1.5">
            <Stars value={product.rating.average} />
            <Text className="text-sm text-ink-700">
              {product.rating.average.toFixed(1)} ({product.rating.count})
            </Text>
          </View>
        ) : (
          <View />
        )}
        {product.kitOnly ? null : <WishlistHeart productId={product.id} />}
      </View>
      {product.kitOnly ? (
        <Card testID="kit-only">
          <H2>{t.catalog.kitOnly.title}</H2>
          <Muted>{product.inKits.length ? t.catalog.kitOnly.hint : t.catalog.kitOnly.none}</Muted>
          {product.inKits.map((k) => (
            <Button
              key={k.slug}
              title={k.name}
              icon="cube-outline"
              variant="secondary"
              onPress={() => router.push(`/kit/${k.slug}`)}
            />
          ))}
        </Card>
      ) : (
        <>
          <Price
            paise={sku.offer?.pricePaise ?? sku.pricePaise}
            mrpPaise={sku.mrpPaise}
            label={sku.offer?.label}
          />
          <Muted>{t.catalog.inclGst}</Muted>
          {product.optionAxes.size ? (
            <SizeGuide
              slug={product.slug}
              skus={product.skus}
              chosenSkuId={sku.id}
              onChoose={(o) => setOpts(o)}
            />
          ) : null}
          {Object.entries(product.optionAxes).map(([axis, values]) => (
            <View key={axis} className="gap-1">
              <Text className="text-sm font-medium capitalize text-ink-700">{axis}</Text>
              <Chips
                options={values.map((v) => ({ value: v, label: v }))}
                value={opts[axis] ?? sku.options[axis] ?? ''}
                onChange={(v) => setOpts({ ...sku.options, ...opts, [axis]: v })}
              />
            </View>
          ))}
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
          {sku && pincode && availability?.reason === 'out_of_stock' ? (
            <StockAlert skuId={sku.id} pincode={pincode} />
          ) : null}
          {msg?.ok ? (
            <Button
              title={t.cart.viewCart}
              icon="bag-handle-outline"
              variant="secondary"
              onPress={() => router.push('/cart')}
            />
          ) : null}
        </>
      )}
      {product.description ? (
        <Card>
          <H2>{t.catalog.description}</H2>
          <Body>{product.description}</Body>
        </Card>
      ) : null}
      <Card>
        <H2>{t.catalog.details}</H2>
        {factRows(product).map(([label, value]) => (
          <Row key={label} label={label} value={value} />
        ))}
        {product.schools.length ? (
          <Row label={t.catalog.schools} value={product.schools.map((s) => s.name).join(', ')} />
        ) : null}
      </Card>
      <Reviews slug={slug} />
      <Recommendations slug={slug} pincode={pincode} categoryName={product.category.name} />
      <RecentlyViewed exclude={product.slug} />
    </Screen>
  );
}
