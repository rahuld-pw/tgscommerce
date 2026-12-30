import { formatInr } from '@gk/api-client';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { addressText } from '../../components/address-form';
import { Qr } from '../../components/qr';
import { QueueCard } from '../../components/queue-card';
import { LiveCard } from '../../components/live-card';
import { ExchangeCard } from '../../components/exchange-card';
import { HelpCard } from '../../components/help-card';
import { ScratchCard } from '../../components/prize-card';
import { SlotPicker } from '../../components/slot-picker';
import {
  Badge,
  Body,
  Button,
  Card,
  Chips,
  ErrorBox,
  Field,
  H1,
  H2,
  Loading,
  Muted,
  Notice,
  Row,
  Screen,
} from '../../components/ui';
import { api, call, errorText, type Schemas } from '../../lib/api';
import { format, t } from '../../lib/i18n';
import { deliveryQrPayload, istDate, istDateTime, pickupQrPayload } from '../../lib/logic';
import { useLoad } from '../../lib/use-load';
import { useLocation } from '../../lib/location';
import { refreshCartQuantities } from '../../lib/cart-quantities';
import { openSignedIn } from '../../lib/web';

type Order = Schemas['OrderDetail'];
type Shipment = Order['shipmentDetails'][number];
/** Shipment states where a pickup time can still be booked (core growth/slots.ts BOOKABLE). */
const SLOT_STATUSES: readonly string[] = [
  'awaiting_transfer',
  'confirmed',
  'packing',
  'ready_for_pickup',
];
type Reason = keyof typeof t.orders.returnReasons;

/** Pay a pay-at-store pickup online now (D-156): the server makes the link and the amount. */
function PayOnline({ s }: { s: Shipment }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await call(
        api.POST('/shipments/{shipmentId}/payment-link', {
          params: { path: { shipmentId: s.id } },
          body: {},
        }),
      );
      await Linking.openURL(r.url);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View className="gap-2">
      <Button
        title={format(t.paymentLinks.pay, { amount: formatInr(s.duePaise) })}
        icon="card-outline"
        busy={busy}
        onPress={() => open()}
        testID="pay-online"
      />
      <Muted>{t.paymentLinks.payOnlineHint}</Muted>
      {error ? <ErrorBox message={error} /> : null}
    </View>
  );
}

const DELIVERY_SLOT_STATUSES: string[] = [
  'awaiting_transfer',
  'awaiting_stock',
  'confirmed',
  'packing',
  'rescheduled',
];

function ShipmentCard({
  s,
  names,
  orderNo,
  onEnded,
}: {
  s: Shipment;
  names: Map<string, string>;
  orderNo: string;
  onEnded: () => void;
}) {
  const ready = s.status === 'ready_for_pickup';
  return (
    <Card testID="shipment">
      <View className="flex-row items-center justify-between">
        <H2>{format(t.orders.shipment, { no: s.shipmentNo })}</H2>
        <Badge
          label={t.orders.shipmentStatus[s.status]}
          tone={s.status === 'delivered' ? 'success' : s.status === 'cancelled' ? 'danger' : 'info'}
        />
      </View>
      <Muted>
        {s.mode === 'pickup'
          ? format(t.catalog.pickupAt, { name: s.location.name })
          : format(t.catalog.deliveryFrom, { name: s.location.name })}
      </Muted>
      {s.items.map((i) => (
        <Body key={i.orderItemId}>
          {names.get(i.orderItemId) ?? ''} × {i.quantity}
        </Body>
      ))}
      {s.duePaise > 0 ? <PayOnline s={s} /> : null}
      {s.mode === 'pickup' && SLOT_STATUSES.includes(s.status) ? (
        <SlotPicker shipmentId={s.id} />
      ) : null}
      {s.mode === 'pickup' && ready ? <QueueCard shipmentId={s.id} /> : null}
      {s.mode === 'own_delivery' && DELIVERY_SLOT_STATUSES.includes(s.status) ? (
        <SlotPicker shipmentId={s.id} kind="delivery" />
      ) : null}
      {s.mode === 'pickup' && s.pickupCode && ready ? (
        <View className="items-center gap-2 rounded-md bg-brand-50 p-3">
          <Text className="text-sm text-ink-700">{t.orders.pickupCode}</Text>
          <Text testID="pickup-code" className="text-3xl font-bold tracking-widest text-ink-900">
            {s.pickupCode}
          </Text>
          <Qr value={pickupQrPayload(s.shipmentNo, s.pickupCode)} size={200} />
          <Muted>{format(t.orders.pickupCodeHint, { name: s.location.name })}</Muted>
        </View>
      ) : null}
      {s.mode === 'pickup' &&
      !s.pickupCode &&
      ['awaiting_transfer', 'awaiting_stock', 'confirmed', 'packing'].includes(s.status) ? (
        <Muted>{t.orders.pickupCodeSoon}</Muted>
      ) : null}
      {s.pickupWindow ? (
        <Muted>
          {format(t.orders.pickupWindow, {
            from: istDate(s.pickupWindow.readyDate),
            until: istDate(s.pickupWindow.collectBy),
          })}
        </Muted>
      ) : null}
      {s.mode === 'pickup' ? (
        <Muted>{format(t.orders.storeHours, { address: s.location.address })}</Muted>
      ) : null}
      {s.mode !== 'pickup' &&
      !s.deliveryOtp &&
      [
        'awaiting_transfer',
        'awaiting_stock',
        'confirmed',
        'packing',
        'ready_to_ship',
        'rescheduled',
        'awb_assigned',
        'picked_up_by_courier',
        'in_transit',
        'ndr',
      ].includes(s.status) ? (
        <Muted>{t.orders.deliveryCodeSoon}</Muted>
      ) : null}
      {s.mode === 'own_delivery' && s.status === 'out_for_delivery' ? (
        <LiveCard shipmentId={s.id} orderNo={orderNo} onEnded={onEnded} />
      ) : null}
      {s.deliveryOtp ? (
        <View className="items-center gap-1 rounded-md bg-brand-50 p-3">
          <Qr value={deliveryQrPayload(s.shipmentNo, s.deliveryOtp)} size={200} />
          <Text className="text-sm text-ink-700">{t.orders.deliveryOtp}</Text>
          <Text testID="delivery-otp" className="text-3xl font-bold tracking-widest text-ink-900">
            {s.deliveryOtp}
          </Text>
          <Muted>{t.orders.deliveryOtpHint}</Muted>
        </View>
      ) : null}
      {s.etaMinDate && s.mode !== 'pickup' && s.status !== 'delivered' ? (
        <Muted>
          {format(t.orders.eta, {
            eta:
              s.etaMaxDate && s.etaMaxDate !== s.etaMinDate
                ? `${istDate(s.etaMinDate)} – ${istDate(s.etaMaxDate)}`
                : istDate(s.etaMinDate),
          })}
        </Muted>
      ) : null}
      {s.rescheduledFor ? (
        <Muted>{format(t.orders.rescheduledFor, { date: istDate(s.rescheduledFor) })}</Muted>
      ) : null}
      {s.courier ? (
        <View className="gap-1">
          <Text className="text-sm font-medium text-ink-900">{t.orders.courierTitle}</Text>
          <Muted>
            {format(t.orders.courierAwb, {
              courier: s.courier.courierName ?? '',
              awb: s.courier.awb,
            })}
          </Muted>
          {s.tracking.length === 0 ? <Muted>{t.orders.courierNoScans}</Muted> : null}
          {s.tracking.slice(-5).map((x) => (
            <Muted key={x.at + x.status}>
              {istDateTime(x.at)} · {x.status}
              {x.location ? ` · ${x.location}` : ''}
            </Muted>
          ))}
          {s.courier.trackingUrl ? (
            <Button
              title={t.orders.courierTrack}
              variant="ghost"
              onPress={() => Linking.openURL(s.courier!.trackingUrl!)}
            />
          ) : null}
        </View>
      ) : null}
      <View className="gap-1">
        <Text className="text-sm font-medium text-ink-900">{t.orders.timeline}</Text>
        {s.events.map((e) => (
          <Muted key={e.at + e.status}>
            {istDateTime(e.at)} · {t.orders.shipmentStatus[e.status]}
            {e.note ? ` · ${e.note}` : ''}
          </Muted>
        ))}
      </View>
    </Card>
  );
}

function ReturnForm({ order, onDone }: { order: Order; onDone: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<Reason>('damaged');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(order.items.map((i) => [i.id, i.productName]));
  const lines = order.returnable
    .filter((r) => (qty[r.orderItemId] ?? 0) > 0)
    .map((r) => ({ orderItemId: r.orderItemId, quantity: qty[r.orderItemId]!, reason }));
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await call(
        api.POST('/orders/{orderNo}/returns', {
          params: { path: { orderNo: order.orderNo } },
          body: { lines, note: note.trim() || null },
        }),
      );
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <H2>{t.orders.returnTitle}</H2>
      {order.returnable[0] ? (
        <Muted>{format(t.orders.returnHint, { date: istDate(order.returnable[0].until) })}</Muted>
      ) : null}
      {order.returnable.map((r) => {
        const n = qty[r.orderItemId] ?? 0;
        return (
          <View key={r.orderItemId} className="flex-row items-center gap-3">
            <Text className="flex-1 text-sm text-ink-900">{names.get(r.orderItemId)}</Text>
            <Pressable
              accessibilityLabel="Fewer"
              onPress={() => setQty({ ...qty, [r.orderItemId]: Math.max(0, n - 1) })}
              className="h-9 w-9 items-center justify-center rounded-md border border-ink-300"
            >
              <Text>−</Text>
            </Pressable>
            <Text>{n}</Text>
            <Pressable
              accessibilityLabel="More"
              onPress={() => setQty({ ...qty, [r.orderItemId]: Math.min(r.max, n + 1) })}
              className="h-9 w-9 items-center justify-center rounded-md border border-ink-300"
            >
              <Text>+</Text>
            </Pressable>
          </View>
        );
      })}
      <Text className="text-sm font-medium text-ink-700">{t.orders.returnReason}</Text>
      <Chips
        options={(Object.keys(t.orders.returnReasons) as Reason[]).map((k) => ({
          value: k,
          label: t.orders.returnReasons[k],
        }))}
        value={reason}
        onChange={setReason}
      />
      <Field label={t.orders.returnNote} value={note} onChangeText={setNote} multiline />
      {error ? <ErrorBox message={error} /> : null}
      <Button
        title={t.orders.returnSubmit}
        busy={busy}
        disabled={!lines.length}
        onPress={() => submit()}
      />
    </Card>
  );
}

export default function OrderScreen() {
  const { orderNo } = useLocalSearchParams<{ orderNo: string }>();
  const r = useLoad(
    async () => (await call(api.GET('/orders/{orderNo}', { params: { path: { orderNo } } }))).order,
    [orderNo],
  );
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const { pincode, mode } = useLocation();
  // The drop ended while live tracking was open: show the new status.
  const reload = () => void r.reload();

  const cancel = () =>
    Alert.alert(t.orders.cancel, t.mobile.orders.cancelConfirm, [
      { text: t.mobile.common.back, style: 'cancel' },
      {
        text: t.orders.cancelConfirm,
        style: 'destructive',
        onPress: () =>
          void call(
            api.POST('/orders/{orderNo}/cancel', {
              params: { path: { orderNo } },
              body: { reason: 'Cancelled by customer in the app' },
            }),
          )
            .then((x) => {
              r.setData(x.order);
              setNotice(t.orders.cancelled);
            })
            .catch((e) => setError(errorText(e))),
      },
    ]);

  // Buy it again (D-154): the server re-prices and re-checks every line.
  const reorder = async () => {
    setError(null);
    if (!pincode) return setError(t.growth.booklists.chooseLocation);
    try {
      const x = await call(
        api.POST('/orders/{orderNo}/reorder', {
          params: { path: { orderNo } },
          body: { pincode, prefer: mode === 'pickup' ? 'pickup' : 'delivery' },
        }),
      );
      await refreshCartQuantities();
      const msg = format(t.growth.reorder.added, { n: x.added });
      setNotice(
        x.missing.length
          ? `${msg} ${format(t.growth.reorder.missing, { names: x.missing.join(', ') })}`
          : msg,
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (r.loading && !r.data) return <Loading />;
  const o = r.data;
  if (!o)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );
  const names = new Map(o.items.map((i) => [i.id, i.productName]));
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: format(t.orders.orderNo, { no: o.orderNo }) }} />
      {notice ? <Notice tone="success" message={notice} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      <Card>
        <View className="flex-row items-center justify-between">
          <H1>{o.orderNo}</H1>
          <Badge
            label={t.orders.status[o.status]}
            tone={o.status === 'cancelled' ? 'danger' : 'info'}
          />
        </View>
        <Muted>{format(t.orders.placedOn, { date: istDateTime(o.placedAt) })}</Muted>
        <Row label={t.orders.payment} value={t.orders.paymentModes[o.paymentMode]} />
        <Row label={t.cart.total} value={formatInr(o.totalPaise)} />
        {o.address ? (
          <Row label={t.orders.deliverTo} value={`${o.address.name}, ${addressText(o.address)}`} />
        ) : null}
      </Card>
      {o.shipmentDetails.map((s) => (
        <ShipmentCard key={s.id} s={s} names={names} orderNo={o.orderNo} onEnded={reload} />
      ))}
      <Card>
        <H2>{t.orders.priceDetails}</H2>
        {o.items.map((i) => (
          <Row
            key={i.id}
            label={`${i.productName}${i.skuTitle !== i.productName ? ` · ${i.skuTitle}` : ''} × ${i.quantity}`}
            value={formatInr(i.lineTotalPaise)}
          />
        ))}
        {o.shippingPaise ? (
          <Row label={t.cart.deliveryFee} value={formatInr(o.shippingPaise)} />
        ) : null}
        <Row label={t.cart.total} value={formatInr(o.totalPaise)} />
      </Card>
      <ScratchCard orderNo={o.orderNo} />
      <ExchangeCard orderNo={o.orderNo} />
      <HelpCard
        orderNo={o.orderNo}
        shipments={o.shipmentDetails.map((s) => ({ id: s.id, shipmentNo: s.shipmentNo }))}
      />
      {o.returns.length ? (
        <Card>
          <H2>{t.orders.returns}</H2>
          {o.returns.map((x) => (
            <Row
              key={x.id}
              label={`${t.orders.returnSources[x.source]} ${x.returnNo}`}
              value={t.orders.returnStatus[x.status]}
            />
          ))}
        </Card>
      ) : null}
      {o.refunds.length ? (
        <Card>
          <H2>{t.orders.refunds}</H2>
          {o.refunds.map((x) => (
            <Row
              key={x.createdAt + x.amountPaise}
              label={istDateTime(x.createdAt)}
              value={format(t.orders.refundLine, {
                amount: formatInr(x.amountPaise),
                status: t.orders.refundStatus[x.status],
              })}
            />
          ))}
        </Card>
      ) : null}
      {o.returnable.length && !returning ? (
        <Button
          title={t.mobile.orders.returnItems}
          variant="secondary"
          onPress={() => setReturning(true)}
        />
      ) : null}
      {returning ? (
        <ReturnForm
          order={o}
          onDone={() => {
            setReturning(false);
            setNotice(t.orders.returnRequested);
            void r.reload();
          }}
        />
      ) : null}
      <Button
        title={t.growth.reorder.button}
        icon="refresh-outline"
        variant="secondary"
        onPress={() => reorder()}
      />
      {o.canCancel ? <Button title={t.orders.cancel} variant="danger" onPress={cancel} /> : null}
      <Button
        title={t.mobile.orders.openWeb}
        variant="ghost"
        onPress={() =>
          void openSignedIn(`/orders/${o.orderNo}`).catch((e) => setError(errorText(e)))
        }
      />
    </Screen>
  );
}
