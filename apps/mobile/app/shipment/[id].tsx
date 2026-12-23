import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Share, View } from 'react-native';
import { addressText } from '../../components/address-form';
import {
  Badge,
  Body,
  Button,
  Card,
  Chips,
  ErrorBox,
  H1,
  H2,
  Loading,
  Muted,
  Row,
  Screen,
} from '../../components/ui';
import { api, call, errorText, type Schemas } from '../../lib/api';
import { format, t } from '../../lib/i18n';
import { istDate, istDateTime } from '../../lib/logic';
import { useLoad } from '../../lib/use-load';

type Detail = Schemas['ShipmentDetail'];
type Action = 'start_packing' | 'mark_packed' | 'assign_agent' | 'dispatch' | 'handed_to_courier';

/** Store-mode shipment panel: the next moves this user may make, plus the order facts. */
const CLOSED = new Set(['delivered', 'cancelled', 'expired', 'rto_delivered']);

export default function ShipmentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const r = useLoad(
    async () =>
      (await call(api.GET('/shipments/{shipmentId}', { params: { path: { shipmentId: id } } })))
        .shipment,
    [id],
  );
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Payment link for a pay-at-store pickup (D-156), shared from the phone (WhatsApp etc.).
  const shareLink = async () => {
    if (!r.data) return;
    setError(null);
    try {
      const link = await call(
        api.POST('/shipments/{shipmentId}/payment-link', {
          params: { path: { shipmentId: id } },
          body: {},
        }),
      );
      await Share.share({
        message: format(t.paymentLinks.shareText, { orderNo: r.data.orderNo, url: link.url }),
      });
    } catch (e) {
      setError(errorText(e));
    }
  };

  const act = async (action: Action, agentId?: string | null) => {
    if (!r.data) return;
    setBusy(action);
    setError(null);
    try {
      const res = await call(
        api.POST('/shipments/{shipmentId}/actions', {
          params: { path: { shipmentId: id } },
          body: {
            action,
            version: r.data.version,
            ...(action === 'assign_agent' ? { agentId } : {}),
          },
        }),
      );
      r.setData(res.shipment);
    } catch (e) {
      setError(errorText(e));
      void r.reload();
    } finally {
      setBusy(null);
    }
  };

  if (r.loading && !r.data) return <Loading />;
  const s = r.data;
  if (!s)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );
  const staff = s.as.some((a) => ['staff', 'manager', 'admin'].includes(a));
  const can = (to: Detail['status']) => staff && s.next.includes(to);
  const buttons: { action: Action; title: string }[] = [];
  if (can('packing')) buttons.push({ action: 'start_packing', title: t.fulfilment.startPacking });
  if (can('ready_for_pickup'))
    buttons.push({ action: 'mark_packed', title: t.fulfilment.markReady });
  if (can('ready_to_ship')) buttons.push({ action: 'mark_packed', title: t.fulfilment.markPacked });
  if (can('out_for_delivery') && s.mode === 'own_delivery' && s.agentId)
    buttons.push({ action: 'dispatch', title: t.fulfilment.dispatch });
  if (can('picked_up_by_courier'))
    buttons.push({ action: 'handed_to_courier', title: t.fulfilment.courier.handedOver });
  const assignable =
    staff &&
    s.mode === 'own_delivery' &&
    s.agents.length > 0 &&
    ['confirmed', 'packing', 'rescheduled', 'delivery_failed'].includes(s.status);

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: s.shipmentNo }} />
      <Card testID="shipment-panel">
        <View className="flex-row items-center justify-between">
          <H1>{s.shipmentNo}</H1>
          <Badge label={t.orders.shipmentStatus[s.status]} tone="info" />
        </View>
        <Muted>
          {format(t.fulfilment.order, { no: s.orderNo })} · {t.fulfilment.modes[s.mode]}
        </Muted>
        <Row label={t.fulfilment.customer} value={s.customerName} />
        {s.customerPhone ? (
          <Button
            title={`${t.agent.call} ${s.customerPhone}`}
            variant="ghost"
            onPress={() => void Linking.openURL(`tel:${s.customerPhone}`)}
          />
        ) : null}
        {s.address ? <Row label={t.fulfilment.address} value={addressText(s.address)} /> : null}
        {s.collectBy ? (
          <Muted>{format(t.fulfilment.collectBy, { date: istDate(s.collectBy) })}</Muted>
        ) : null}
        {s.paymentMode === 'cod' ? <Badge label={t.checkout.cod} tone="warning" /> : null}
        {s.codeHint ? <Muted>{format(t.fulfilment.codeHint, { hint: s.codeHint })}</Muted> : null}
      </Card>
      <Card>
        <H2>{t.fulfilment.items}</H2>
        {s.items.map((i) => (
          <Body key={i.id}>
            {i.skuCode} · {i.name} × {i.quantity}
            {i.openBoxResult !== 'pending' ? ` · ${i.openBoxResult}` : ''}
          </Body>
        ))}
      </Card>
      {error ? <ErrorBox message={error} /> : null}
      {assignable ? (
        <Card>
          <H2>{t.mobile.store.assignAgent}</H2>
          <Chips
            options={[
              { value: '', label: t.fulfilment.unassign },
              ...s.agents.map((a) => ({ value: a.id, label: a.name })),
            ]}
            value={s.agentId ?? ''}
            onChange={(v) => void act('assign_agent', v || null)}
          />
        </Card>
      ) : null}
      {buttons.map((b) => (
        <Button
          key={b.action + b.title}
          title={b.title}
          busy={busy === b.action}
          disabled={!!busy}
          onPress={() => void act(b.action)}
        />
      ))}
      {staff && s.paymentMode === 'pay_at_store' && s.duePaise > 0 && !CLOSED.has(s.status) ? (
        <Button
          title={t.paymentLinks.share}
          icon="share-social-outline"
          variant="secondary"
          disabled={!!busy}
          onPress={() => void shareLink()}
        />
      ) : null}
      {s.as.includes('agent') && s.status === 'out_for_delivery' ? (
        <Button title={t.agent.start} onPress={() => router.push(`/agent/${s.id}`)} />
      ) : null}
      {staff && !buttons.length && !assignable ? <Muted>{t.mobile.store.noActions}</Muted> : null}
      {staff ? <Muted>{t.mobile.store.managerOnWeb}</Muted> : null}
      {s.courier ? (
        <Card>
          <H2>{t.fulfilment.courier.title}</H2>
          <Muted>
            {format(t.fulfilment.courier.awbLine, {
              courier: s.courier.courierName ?? '',
              awb: s.courier.awb,
            })}
          </Muted>
          {s.courier.pickupScheduledFor ? (
            <Muted>
              {format(t.fulfilment.courier.pickupOn, {
                date: istDate(s.courier.pickupScheduledFor),
              })}
            </Muted>
          ) : null}
        </Card>
      ) : null}
      <Card>
        <H2>{t.fulfilment.timeline}</H2>
        {s.events.map((e) => (
          <Muted key={e.at + e.to}>
            {istDateTime(e.at)} · {t.orders.shipmentStatus[e.to]}
            {e.reason ? ` · ${e.reason}` : ''}
          </Muted>
        ))}
      </Card>
    </Screen>
  );
}
