import type { Schemas } from '../lib/api';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../lib/api';
import { format, t } from '../lib/i18n';
import { openSignedIn } from '../lib/web';
import { Button, Card, Muted } from './ui';

const L = t.orders.live;
type Live = Schemas['LiveTracking'];

/**
 * Live tracking in the app (D-205): how far away the delivery is, refreshed every 15 s. The map
 * itself is the web order page (OpenFreeMap), opened signed in, so the app needs no map module.
 */
export function LiveCard({
  shipmentId,
  orderNo,
  onEnded,
}: {
  shipmentId: string;
  orderNo: string;
  onEnded: () => void;
}) {
  const [live, setLive] = useState<Live | null>(null);
  const ended = useRef(onEnded);
  useEffect(() => {
    ended.current = onEnded;
  });
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        // Polled directly (not through `call`) so the activity bar stays quiet.
        const r = await api.GET('/me/shipments/{shipmentId}/live', {
          params: { path: { shipmentId } },
        });
        if (stop || !r.data) return;
        if (!r.data.active) {
          stop = true;
          ended.current();
          return;
        }
        setLive(r.data);
      } catch {
        // No signal for a moment: the next tick tries again.
      }
    };
    void tick();
    const id = setInterval(() => void tick(), 15_000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [shipmentId]);

  if (!live) return null;
  const who = live.agentFirstName
    ? format(L.onTheWay, { name: live.agentFirstName })
    : L.onTheWayNoName;
  const summary = !live.position
    ? L.waiting
    : live.etaMinutes != null && live.distanceKm != null
      ? `${format(L.eta, { min: live.etaMinutes })} · ${format(L.distance, {
          km: live.distanceKm.toFixed(1),
        })}`
      : L.noPin;
  return (
    <Card testID="live-tracking">
      <View className="flex-row items-center gap-2">
        <View className="h-2.5 w-2.5 rounded-full bg-success" />
        <Text className="flex-1 font-semibold text-ink-900">
          {L.title} · {who}
        </Text>
      </View>
      <Text className="text-ink-700">{summary}</Text>
      {live.position ? (
        <Muted>
          {format(L.updated, {
            time: new Date(live.position.updatedAt).toLocaleTimeString('en-IN', {
              hour: 'numeric',
              minute: '2-digit',
            }),
          })}
        </Muted>
      ) : null}
      <Button
        title={L.openMap}
        icon="map-outline"
        variant="secondary"
        onPress={() => void openSignedIn(`/orders/${orderNo}`)}
      />
    </Card>
  );
}
