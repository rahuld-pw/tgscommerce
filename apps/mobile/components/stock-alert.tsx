import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';
import { Button, Muted } from './ui';

const S = t.stockAlerts;

/** "Notify me when it's back" for a sold-out SKU at the shopper's pincode (D-168). */
export function StockAlert({ skuId, pincode }: { skuId: string; pincode: string }) {
  const session = useSession();
  const signedIn = !!session.user;
  const r = useLoad(
    async () => (signedIn ? (await call(api.GET('/me/stock-alerts'))).alerts : []),
    [signedIn, skuId],
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const watching = saved || !!r.data?.some((a) => a.skuId === skuId && a.status === 'waiting');

  if (watching)
    return (
      <Text className="rounded-md bg-green-50 p-3 text-sm text-emerald-700" testID="stock-alert">
        {format(S.watching, { pincode })}
      </Text>
    );
  if (!signedIn)
    return (
      <Button
        title={S.login}
        variant="secondary"
        icon="notifications-outline"
        onPress={() => router.push('/login')}
      />
    );
  const watch = async () => {
    setError(null);
    try {
      await call(api.POST('/me/stock-alerts', { body: { skuId, pincode } }));
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <>
      <Button title={S.notify} variant="secondary" icon="notifications-outline" onPress={watch} />
      <Muted>{format(S.notifyHint, { pincode })}</Muted>
      {error ? <Text className="text-sm text-rose-700">{error}</Text> : null}
    </>
  );
}
