import { formatInr } from '@gk/api-client';
import { colors } from '@gk/ui-tokens';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { CartSummary } from '../../components/cart-summary';
import {
  Badge,
  Button,
  Card,
  Chips,
  Empty,
  ErrorBox,
  Field,
  Icon,
  Loading,
  Muted,
  Screen,
  shadow,
} from '../../components/ui';
import { api, call, errorText, type Schemas } from '../../lib/api';
import { tap } from '../../lib/haptics';
import { format, t } from '../../lib/i18n';
import { useLocation } from '../../lib/location';
import { istDate } from '../../lib/logic';
import { useSession } from '../../lib/session';
import { useLoad, useReloadOnFocus } from '../../lib/use-load';
import { refreshCartQuantities } from '../../lib/cart-quantities';

type Cart = Schemas['Cart'];

function Line({ l, onChange }: { l: Cart['lines'][number]; onChange: (c: Cart) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const patch = async (body: {
    quantity?: number;
    fulfilment?: 'pickup' | 'delivery';
    pickupLocationId?: string | null;
  }) => {
    setBusy(true);
    setError(null);
    try {
      const r = await call(
        api.PATCH('/cart/items/{itemId}', { params: { path: { itemId: l.id } }, body }),
      );
      onChange(r.cart);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      onChange(
        (await call(api.DELETE('/cart/items/{itemId}', { params: { path: { itemId: l.id } } })))
          .cart,
      );
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const choices = [
    ...(l.delivery ? [{ value: 'delivery', label: t.cart.delivery }] : []),
    ...l.pickupOptions.map((o) => ({
      value: o.locationId,
      label: format(t.cart.pickupAt, { name: o.name }),
    })),
  ];
  const current = l.fulfilment === 'delivery' ? 'delivery' : (l.pickupLocationId ?? '');
  return (
    <Card testID="cart-line">
      <View className="flex-row gap-3">
        <View className="h-16 w-16 items-center justify-center rounded-xl bg-brand-50">
          <Icon name={l.isKit ? 'bag-handle' : 'book'} size={28} color={colors.brand[400]} />
        </View>
        <View className="flex-1 gap-0.5">
          <Text numberOfLines={2} className="text-base font-semibold text-ink-900">
            {l.productName}
          </Text>
          {l.title !== l.productName ? <Muted>{l.title}</Muted> : null}
          {l.unitPricePaise != null ? (
            <Text className="text-base font-extrabold text-ink-900">
              {formatInr(l.unitPricePaise * l.quantity)}
              {l.quantity > 1 ? (
                <Text className="text-xs font-normal text-ink-500">
                  {`  ${format(t.cart.each, { amount: formatInr(l.unitPricePaise) })}`}
                </Text>
              ) : null}
            </Text>
          ) : null}
        </View>
      </View>
      {l.offerLabel ? <Badge label={l.offerLabel} tone="brand" /> : null}
      {l.priceChange ? (
        <Badge
          tone="warning"
          label={format(t.cart.priceChanged, {
            from: formatInr(l.priceChange.fromPaise),
            to: formatInr(l.priceChange.toPaise),
          })}
        />
      ) : null}
      {l.problem ? (
        <Text className="text-sm text-danger">
          {l.problemMessage ?? t.cart.problems[l.problem]}
        </Text>
      ) : null}
      {choices.length > 1 ? (
        <Chips
          options={choices}
          value={current}
          onChange={(v) =>
            void patch(
              v === 'delivery'
                ? { fulfilment: 'delivery' }
                : { fulfilment: 'pickup', pickupLocationId: v },
            )
          }
        />
      ) : null}
      <View className="flex-row items-center gap-3">
        <View className="flex-row items-center rounded-full border border-ink-300 bg-surface">
          <Pressable
            accessibilityLabel={format(t.catalog.decrease, { name: l.productName })}
            disabled={busy || l.quantity <= 1}
            onPress={() => {
              tap();
              void patch({ quantity: l.quantity - 1 });
            }}
            className={`h-10 w-10 items-center justify-center rounded-full ${l.quantity <= 1 ? 'opacity-40' : 'active:bg-ink-100'}`}
          >
            <Icon name="remove" size={18} color={colors.ink[900]} />
          </Pressable>
          <Text
            className="min-w-8 text-center text-base font-bold text-ink-900"
            accessibilityLabel={t.cart.quantity}
          >
            {l.quantity}
          </Text>
          <Pressable
            accessibilityLabel={format(t.catalog.increase, { name: l.productName })}
            disabled={busy || (l.maxQuantity != null && l.quantity >= l.maxQuantity)}
            onPress={() => {
              tap();
              void patch({ quantity: l.quantity + 1 });
            }}
            className="h-10 w-10 items-center justify-center rounded-full active:bg-ink-100"
          >
            <Icon name="add" size={18} color={colors.ink[900]} />
          </Pressable>
        </View>
        <View className="flex-1" />
        <Button
          title={t.cart.remove}
          icon="trash-outline"
          variant="ghost"
          onPress={() => remove()}
        />
      </View>
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
    </Card>
  );
}

/** Pickup first (D-125): offer the other way for the whole cart, with the fee it costs or saves. */
function SwitchCard({
  cart,
  onSwitch,
}: {
  cart: Schemas['Cart'];
  onSwitch: (to: 'pickup' | 'delivery') => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const { toDelivery, toPickup } = cart.switchOptions;
  const now = cart.quote?.totals.shippingPaise ?? 0;
  const row = (to: 'pickup' | 'delivery', title: string, detail: string, button: string) => (
    <Card key={to}>
      <Text className="font-semibold text-ink-900">{title}</Text>
      <Muted>{detail}</Muted>
      <Button
        title={button}
        variant={to === 'pickup' ? 'primary' : 'secondary'}
        busy={busy}
        onPress={() => {
          setBusy(true);
          void onSwitch(to).finally(() => setBusy(false));
        }}
      />
    </Card>
  );
  return (
    <>
      {toPickup
        ? row(
            'pickup',
            t.cart.switch.pickupTitle,
            now > toPickup.shippingPaise
              ? format(t.cart.switch.pickupSaves, {
                  n: toPickup.lines,
                  amount: formatInr(now - toPickup.shippingPaise),
                })
              : format(t.cart.switch.pickupFree, { n: toPickup.lines }),
            t.cart.switch.pickupButton,
          )
        : null}
      {toDelivery
        ? row(
            'delivery',
            t.cart.switch.deliveryTitle,
            toDelivery.shippingPaise > now
              ? format(t.cart.switch.deliveryFee, {
                  n: toDelivery.lines,
                  amount: formatInr(toDelivery.shippingPaise - now),
                })
              : format(t.cart.switch.deliveryFree, { n: toDelivery.lines }),
            t.cart.switch.deliveryButton,
          )
        : null}
    </>
  );
}

export default function CartScreen() {
  const { pincode, setMode } = useLocation();
  const { user } = useSession();
  const r = useLoad(
    async () =>
      (await call(api.GET('/cart', { params: { query: pincode ? { pincode } : {} } }))).cart,
    [pincode],
  );
  useReloadOnFocus(r.reload);
  // Keep the steppers on product cards in step with changes made here.
  useEffect(() => void refreshCartQuantities(), [r.data]);
  const [coupon, setCoupon] = useState('');
  const [optError, setOptError] = useState<string | null>(null);
  const setOptions = async (body: { shipTogether?: boolean; couponCode?: string | null }) => {
    setOptError(null);
    try {
      r.setData((await call(api.PATCH('/cart', { body }))).cart);
    } catch (e) {
      setOptError(errorText(e));
    }
  };

  const cart = r.data;
  if (r.loading && !cart) return <Loading />;
  const total = cart?.quote?.totals.totalPaise;
  return (
    <View className="flex-1 bg-canvas">
      <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
        {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
        {cart && cart.lines.length === 0 ? (
          <>
            <Empty icon="bag-handle-outline" message={t.cart.empty} />
            <Button
              title={t.cart.continueShopping}
              icon="storefront-outline"
              onPress={() => router.push('/')}
            />
            <Button
              title={t.growth.booklists.shopTitle}
              icon="library-outline"
              variant="secondary"
              onPress={() => router.push('/booklists')}
            />
          </>
        ) : null}
        {cart?.lines.map((l) => (
          <Line key={l.id} l={l} onChange={r.setData} />
        ))}
        {cart && cart.lines.length ? (
          <>
            {cart.freeDelivery ? <FreeDeliveryBar hint={cart.freeDelivery} /> : null}
            <SwitchCard
              cart={cart}
              onSwitch={async (to) => {
                // setMode keeps the choice and moves the cart lines (POST /cart/fulfilment).
                await setMode(to);
                r.reload();
              }}
            />
            <Card>
              <Text className="text-sm text-ink-700">
                {cart.shipments.length === 1
                  ? t.cart.oneShipment
                  : format(t.cart.shipments, { n: cart.shipments.length })}
              </Text>
              {cart.shipments.map((s) => {
                const store =
                  s.mode === 'pickup'
                    ? cart.pickupStores.find((p) => p.locationId === s.locationId)
                    : undefined;
                return (
                  <View key={s.key} className="gap-0.5">
                    <Muted>
                      {s.mode === 'pickup'
                        ? format(t.cart.shipmentPickup, {
                            name: s.locationName,
                            date: s.readyDate ? istDate(s.readyDate) : '',
                          })
                        : format(t.cart.shipmentDelivery, {
                            mode: s.mode === 'courier' ? t.catalog.courier : t.catalog.ownDelivery,
                            name: s.locationName,
                            eta:
                              s.etaMinDays === s.etaMaxDays
                                ? format(t.catalog.deliveryInExact, { n: s.etaMinDays })
                                : format(t.catalog.deliveryIn, {
                                    min: s.etaMinDays,
                                    max: s.etaMaxDays,
                                  }),
                          })}
                    </Muted>
                    {s.backorder ? (
                      <Text className="text-xs text-ink-700" testID="shipment-backorder">
                        {t.cart.backorder}
                      </Text>
                    ) : null}
                    {store ? (
                      <Text className="text-xs text-ink-700" testID="pickup-address">
                        {store.name}, {store.addressLine}, {store.city} {store.pincode}
                        {store.phone ? ` · ${t.cart.storePhone} ${store.phone}` : ''}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1">
                  <Text className="text-sm font-medium text-ink-900">{t.cart.shipTogether}</Text>
                  <Muted>{t.cart.shipTogetherHint}</Muted>
                </View>
                <Switch
                  accessibilityLabel={t.cart.shipTogether}
                  value={cart.shipTogether}
                  onValueChange={(v) => void setOptions({ shipTogether: v })}
                />
              </View>
            </Card>
            <Card>
              {cart.couponCode ? (
                <View className="flex-row items-center justify-between">
                  <Text className="text-sm text-success">
                    {cart.quote?.coupon
                      ? format(t.cart.couponApplied, {
                          code: cart.couponCode,
                          amount: formatInr(
                            cart.quote.coupon.discountPaise +
                              cart.quote.coupon.shippingDiscountPaise,
                          ),
                        })
                      : cart.couponCode}
                  </Text>
                  <Button
                    title={t.cart.removeCoupon}
                    variant="ghost"
                    onPress={() => setOptions({ couponCode: null })}
                  />
                </View>
              ) : (
                <>
                  <Field
                    label={t.cart.coupon}
                    value={coupon}
                    onChangeText={(v) => setCoupon(v.toUpperCase())}
                    autoCapitalize="characters"
                  />
                  <Button
                    title={t.cart.applyCoupon}
                    variant="secondary"
                    disabled={!coupon.trim()}
                    onPress={() => setOptions({ couponCode: coupon.trim() })}
                  />
                </>
              )}
              {cart.quote?.couponProblem ? (
                <Text className="text-sm text-danger">{cart.quote.couponProblem.message}</Text>
              ) : null}
              {optError ? <Text className="text-sm text-danger">{optError}</Text> : null}
            </Card>
            {cart.quote ? <CartSummary quote={cart.quote} /> : null}
            {!cart.ready ? <ErrorBox message={t.cart.fixProblems} /> : null}
          </>
        ) : null}
      </Screen>
      {cart && cart.lines.length ? (
        <View
          style={shadow}
          className="flex-row items-center gap-3 border-t border-ink-100 bg-surface px-4 pb-6 pt-3"
        >
          <View>
            <Text className="text-xs text-ink-500">{t.cart.total}</Text>
            <Text testID="cart-total" className="text-xl font-extrabold text-ink-900">
              {total != null ? formatInr(total) : '–'}
            </Text>
          </View>
          <View className="flex-1">
            <Button
              testID="checkout"
              icon="arrow-forward"
              title={user ? t.cart.checkout : t.cart.loginToCheckout}
              disabled={!cart.ready}
              onPress={() => router.push(user ? '/checkout' : '/login')}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** "Add ₹120 more for free delivery" (D-153); amounts come from the server cart. */
function FreeDeliveryBar({ hint }: { hint: NonNullable<Cart['freeDelivery']> }) {
  const pct = Math.min(100, Math.round((hint.merchandisePaise / hint.thresholdPaise) * 100));
  return (
    <Card>
      <View className="flex-row items-center gap-2">
        <Icon name="bicycle-outline" size={18} color={colors.accent[600]} />
        <Text className="flex-1 text-sm font-semibold text-ink-900">
          {format(t.cart.freeDelivery.more, {
            amount: formatInr(hint.remainingPaise),
            fee: formatInr(hint.feePaise),
          })}
        </Text>
      </View>
      <View
        className="h-2 overflow-hidden rounded-full bg-ink-100"
        accessibilityRole="progressbar"
        accessibilityLabel={t.cart.freeDelivery.label}
        accessibilityValue={{ min: 0, max: 100, now: pct }}
      >
        <View className="h-full rounded-full bg-accent-500" style={{ width: `${pct}%` }} />
      </View>
    </Card>
  );
}
