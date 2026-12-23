import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';
import { Button, Muted } from './ui';

const Q = t.queue;

/** At the store: take a queue token for a ready pickup and follow your place (D-164). */
export function QueueCard({ shipmentId }: { shipmentId: string }) {
  const r = useLoad(
    async () =>
      (
        await call(
          api.GET('/me/shipments/{shipmentId}/queue-token', {
            params: { path: { shipmentId } },
          }),
        )
      ).token,
    [shipmentId],
  );
  const [error, setError] = useState<string | null>(null);
  const token = r.data;
  const live = token && (token.status === 'waiting' || token.status === 'called');
  // Follow the queue while the token is live.
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => void r.reload(), 15_000);
    return () => clearInterval(id);
  }, [live]);

  const take = async () => {
    setError(null);
    try {
      const res = await call(
        api.POST('/me/shipments/{shipmentId}/queue-token', { params: { path: { shipmentId } } }),
      );
      r.setData(res.token);
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (r.loading) return null;
  if (!token || !live)
    return (
      <View className="gap-2 rounded-md bg-canvas p-3" testID="queue-card">
        <Text className="font-semibold text-ink-900">{Q.atStore}</Text>
        <Muted>{token ? Q.finished : Q.atStoreHint}</Muted>
        <Button title={Q.take} onPress={take} variant="secondary" icon="ticket" />
        {error ? <Text className="text-sm text-rose-700">{error}</Text> : null}
      </View>
    );
  const called = token.status === 'called';
  return (
    <View
      className={`flex-row items-center gap-4 rounded-md p-3 ${called ? 'bg-green-50' : 'bg-canvas'}`}
      testID="queue-card"
    >
      <View className="items-center">
        <Text className="text-xs uppercase text-ink-500">{Q.yourToken}</Text>
        <Text className="text-3xl font-bold text-ink-900">{token.tokenNo}</Text>
      </View>
      <View className="flex-1">
        {called ? (
          <Text className="font-semibold text-emerald-700">
            {token.counter ? format(Q.calledAt, { counter: token.counter }) : Q.calledYou}
          </Text>
        ) : (
          <>
            <Text className="font-semibold text-ink-900">
              {token.ahead ? format(Q.ahead, { n: token.ahead }) : Q.aheadNone}
            </Text>
            {token.nowServing ? (
              <Muted>
                {Q.nowServing}: {token.nowServing}
              </Muted>
            ) : null}
          </>
        )}
      </View>
    </View>
  );
}
