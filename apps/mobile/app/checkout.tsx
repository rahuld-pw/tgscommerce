import { formatInr } from '@gk/api-client';
import { track } from '../lib/funnel';
import { Stack, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AddressForm, addressText } from '../components/address-form';
import { CartSummary } from '../components/cart-summary';
import {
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
} from '../components/ui';
import { api, call, errorText, type Schemas, ApiError } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { idempotencyKey, paymentChoices, routeForUrl, type PaymentMode } from '../lib/logic';
import { useLoad } from '../lib/use-load';
import { openSignedIn } from '../lib/web';

/** The friendly line for a gift card problem (codes `credit_<problem>`, D-158). */
function creditProblem(e: unknown): string {
  if (e instanceof ApiError && e.code === 'rate_limited') return t.checkout.credit.tooMany;
  const problem = e instanceof ApiError ? e.code.replace(/^credit_/, '') : '';
  const P = t.checkout.credit.problems;
  return P[problem as keyof typeof P] ?? errorText(e);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function Checkout() {
  const { pincode } = useLocation();
  const [key] = useState(() => idempotencyKey());
  const r = useLoad(async () => {
    const [cart, addresses, payments] = await Promise.all([
      call(api.GET('/cart', { params: { query: pincode ? { pincode } : {} } })),
      call(api.GET('/addresses')),
      call(api.GET('/checkout/payment-options')).catch(() => null),
    ]);
    return { cart: cart.cart, addresses: addresses.addresses, payments };
  }, [pincode]);
  const [addressId, setAddressId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState<PaymentMode>('prepaid');
  // Gift card / credit note (D-158): checked on request, sent with the order.
  const [creditCode, setCreditCode] = useState('');
  const [credit, setCredit] = useState<string | null>(null);
  const [creditBad, setCreditBad] = useState<string | null>(null);
  const checkCredit = async () => {
    setCredit(null);
    setCreditBad(null);
    try {
      const c = await call(api.POST('/checkout/credit', { body: { code: creditCode } }));
      setCredit(
        format(t.checkout.credit.balance, { amount: formatInr(c.balancePaise) }) +
          (c.schoolName ? ` · ${format(t.checkout.credit.school, { school: c.schoolName })}` : ''),
      );
    } catch (e) {
      setCreditBad(creditProblem(e));
    }
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<Schemas['CheckoutState'] | null>(null);

  const needsAddress = !!r.data?.cart.lines.some((l) => l.fulfilment === 'delivery');
  const choices = paymentChoices(r.data?.payments, {
    needsAddress,
    totalPaise: r.data?.cart.quote?.totals.totalPaise ?? 0,
    backorder: !!r.data?.cart.shipments.some((s) => s.backorder),
  });
  // A cart change (pickup ↔ delivery, total) can take a mode away: fall back to paying online.
  useEffect(() => {
    if (!choices.includes(mode)) setMode('prepaid');
  }, [choices, mode]);
  useEffect(() => {
    if (!r.data || addressId) return;
    const match =
      r.data.addresses.find((a) => a.isDefault && (!pincode || a.pincode === pincode)) ??
      r.data.addresses.find((a) => a.pincode === pincode) ??
      r.data.addresses[0];
    if (match) setAddressId(match.id);
  }, [r.data, addressId, pincode]);

  const done = (orderNo: string) => {
    track('paid');
    router.replace(`/orders/${orderNo}`);
  };

  /** Poll the session after the browser closes; the server places the order (webhook/callback). */
  const settle = async (id: string) => {
    for (let i = 0; i < 8; i++) {
      const s = await call(
        api.GET('/checkout/{sessionId}', { params: { path: { sessionId: id } } }),
      );
      setSession(s);
      track('checkout');
      if (s.orderNo) return done(s.orderNo);
      if (s.status === 'expired') return setError(t.checkout.expired);
      if (s.status === 'failed') return setError(t.checkout.failed);
      await sleep(1500);
    }
  };

  const pay = async (id: string) => {
    setError(null);
    try {
      const back = await openSignedIn(`/checkout/pay/${id}`);
      const route = routeForUrl(back);
      if (route?.startsWith('/orders/')) return router.replace(route as never);
      await settle(id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const place = async () => {
    if (!r.data?.cart.quote) return;
    setBusy(true);
    setError(null);
    try {
      const s = await call(
        api.POST('/checkout', {
          body: {
            addressId: needsAddress ? addressId : null,
            paymentMode: mode,
            idempotencyKey: key,
            expectedTotalPaise: r.data.cart.quote.totals.totalPaise,
            creditCode: mode === 'prepaid' && creditCode.trim() ? creditCode.trim() : null,
          },
        }),
      );
      setSession(s);
      if (s.orderNo) return done(s.orderNo);
      await pay(s.sessionId);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      const known = t.checkout.errors[code as keyof typeof t.checkout.errors];
      setError(
        code.startsWith('credit_') || code === 'rate_limited'
          ? creditProblem(e)
          : (known ?? errorText(e)),
      );
      if (['cart_changed', 'price_changed', 'coupon_invalid'].includes(code)) void r.reload();
    } finally {
      setBusy(false);
    }
  };

  if (r.loading && !r.data) return <Loading />;
  const cart = r.data?.cart;
  return (
    <Screen>
      <Stack.Screen options={{ title: t.mobile.checkout.title }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {session && !session.orderNo ? (
        <Card>
          <Notice message={t.mobile.checkout.waiting} />
          <Button title={t.mobile.checkout.openAgain} onPress={() => pay(session.sessionId)} />
          <Button
            title={t.mobile.checkout.checkStatus}
            variant="secondary"
            onPress={() => settle(session.sessionId).catch((e) => setError(errorText(e)))}
          />
        </Card>
      ) : null}
      {cart && !session ? (
        <>
          <Card>
            <H2>{t.checkout.address}</H2>
            {!needsAddress ? <Muted>{t.checkout.pickupOnly}</Muted> : null}
            {needsAddress
              ? r.data!.addresses.map((a) => (
                  <Pressable
                    key={a.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: a.id === addressId }}
                    onPress={() => setAddressId(a.id)}
                    className={`rounded-2xl border p-3 ${
                      a.id === addressId ? 'border-brand-600 bg-brand-50' : 'border-ink-300'
                    }`}
                  >
                    <Text className="text-sm font-medium text-ink-900">{a.name}</Text>
                    <Text className="text-sm text-ink-700">{addressText(a)}</Text>
                  </Pressable>
                ))
              : null}
            {needsAddress && adding ? (
              <AddressForm
                defaultPincode={pincode}
                onSaved={(a) => {
                  setAdding(false);
                  setAddressId(a.id);
                  void r.reload();
                }}
              />
            ) : null}
            {needsAddress && !adding ? (
              <Button
                title={t.checkout.addAddress}
                variant="secondary"
                onPress={() => setAdding(true)}
              />
            ) : null}
          </Card>
          <Card>
            <H2>{t.checkout.payment}</H2>
            <Chips
              options={choices.map((value) => ({
                value,
                label:
                  value === 'cod'
                    ? t.checkout.cod
                    : value === 'pay_at_store'
                      ? t.checkout.payAtStore
                      : t.checkout.payOnline,
              }))}
              value={mode}
              onChange={setMode}
            />
            {mode === 'prepaid' ? <Muted>{t.mobile.checkout.payInBrowser}</Muted> : null}
            {mode === 'prepaid' ? (
              <View className="gap-2">
                <Field
                  label={t.checkout.credit.label}
                  placeholder={t.checkout.credit.placeholder}
                  value={creditCode}
                  onChangeText={(v) => {
                    setCreditCode(v);
                    setCredit(null);
                    setCreditBad(null);
                  }}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  hint={credit ?? t.checkout.credit.hint}
                  error={creditBad}
                />
                {creditCode.trim() ? (
                  <Button
                    title={t.checkout.credit.check}
                    variant="secondary"
                    onPress={() => checkCredit()}
                  />
                ) : null}
              </View>
            ) : null}
            {mode === 'pay_at_store' ? <Muted>{t.checkout.payAtStoreHint}</Muted> : null}
          </Card>
          {cart.quote ? <CartSummary quote={cart.quote} /> : null}
          {!cart.ready ? <ErrorBox message={t.cart.fixProblems} /> : null}
          <View className="gap-2">
            <Button
              testID="place-order"
              busy={busy}
              disabled={!cart.ready || !cart.quote || (needsAddress && !addressId)}
              title={
                cart.quote
                  ? format(
                      mode === 'cod'
                        ? t.checkout.placeOrderCod
                        : mode === 'pay_at_store'
                          ? t.checkout.placeOrderStore
                          : t.checkout.placeOrder,
                      {
                        amount: formatInr(cart.quote.totals.totalPaise),
                      },
                    )
                  : t.checkout.title
              }
              onPress={() => place()}
            />
            <Button title={t.checkout.review} variant="ghost" onPress={() => router.back()} />
          </View>
        </>
      ) : null}
    </Screen>
  );
}
