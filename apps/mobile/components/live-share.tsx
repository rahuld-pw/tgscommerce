import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { api } from '../lib/api';
import { format, t } from '../lib/i18n';
import { Button, Card } from './ui';

const SEND_MS = 20_000;
type State = 'starting' | 'on' | 'denied' | 'ended';

/**
 * Live tracking for the delivery person (D-205): while this drop is out for delivery and the
 * screen is open, the phone's position goes to the server every 20 s. It never runs in the
 * background, so sharing stops when the app is closed. 409 from the server ends it.
 */
export function LiveShare({ shipmentId }: { shipmentId: string }) {
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState<State>('starting');
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const latest = useRef<Location.LocationObject | null>(null);
  const ended = useRef(false);

  useEffect(() => {
    if (paused || ended.current) return;
    let stopped = false;
    let sub: Location.LocationSubscription | null = null;
    let lastSent = 0;
    const send = async () => {
      const p = latest.current;
      if (!p || stopped) return;
      lastSent = Date.now();
      try {
        // Sent directly (not through `call`) so the activity bar stays quiet.
        const r = await api.POST('/shipments/{shipmentId}/position', {
          params: { path: { shipmentId } },
          body: {
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            accuracyM: p.coords.accuracy ?? null,
            recordedAt: new Date(p.timestamp).toISOString(),
          },
        });
        if (r.response.status === 409) {
          stop();
          ended.current = true;
          setState('ended');
        } else if (r.response.ok) setSentAt(new Date());
      } catch {
        // No signal for a moment: the next tick tries again.
      }
    };
    const timer = setInterval(() => void send(), SEND_MS);
    const stop = () => {
      stopped = true;
      sub?.remove();
      clearInterval(timer);
    };
    void (async () => {
      const perm = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (stopped) return;
      if (perm?.status !== 'granted') {
        stop();
        setState('denied');
        return;
      }
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 15 },
        (p) => {
          latest.current = p;
          setState('on');
          if (Date.now() - lastSent > SEND_MS) void send();
        },
      );
      if (stopped) sub.remove();
    })();
    return stop;
  }, [paused, shipmentId]);

  const L = t.agent.live;
  const on = !paused && state === 'on';
  const message =
    state === 'denied' ? L.deniedApp : state === 'ended' ? L.ended : paused ? L.paused : L.sharing;
  return (
    <Card testID="live-share">
      <View className="flex-row items-start gap-2.5">
        <View className={`mt-1.5 h-2.5 w-2.5 rounded-full ${on ? 'bg-success' : 'bg-ink-300'}`} />
        <View className="flex-1">
          <Text className="font-semibold text-ink-900">{message}</Text>
          {on ? (
            <Text className="text-xs text-ink-500">
              {sentAt
                ? format(L.lastSent, {
                    time: sentAt.toLocaleTimeString('en-IN', {
                      hour: 'numeric',
                      minute: '2-digit',
                    }),
                  })
                : L.sharingHint}
            </Text>
          ) : null}
        </View>
      </View>
      {state === 'on' || state === 'starting' ? (
        <Button
          title={paused ? L.resume : L.pause}
          icon={paused ? 'navigate' : 'pause'}
          variant="secondary"
          onPress={() => setPaused((x) => !x)}
        />
      ) : null}
    </Card>
  );
}
