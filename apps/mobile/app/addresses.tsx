import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { AddressForm, addressText } from '../components/address-form';
import { Badge, Body, Button, Card, Empty, ErrorBox, H2, Loading, Screen } from '../components/ui';
import { api, call, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { useLoad } from '../lib/use-load';

export default function Addresses() {
  const { pincode } = useLocation();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      await r.reload();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const r = useLoad(async () => (await call(api.GET('/addresses'))).addresses, []);
  if (r.loading && !r.data) return <Loading />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: t.mobile.account.addresses }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {r.data?.length === 0 && !adding ? <Empty message={t.checkout.noAddress} /> : null}
      {r.data?.map((a) => (
        <Card key={a.id}>
          <H2>{a.label ?? a.name}</H2>
          {a.isDefault ? <Badge label={t.addresses.default} tone="brand" /> : null}
          <Body>
            {a.name} · {a.phone}
          </Body>
          <Body>{addressText(a)}</Body>
          {editing === a.id ? (
            <AddressForm
              address={a}
              onSaved={() => {
                setEditing(null);
                void r.reload();
              }}
            />
          ) : (
            <View className="flex-row flex-wrap gap-2">
              {!a.isDefault ? (
                <Button
                  title={t.addresses.makeDefault}
                  variant="secondary"
                  busy={busy === a.id}
                  onPress={() =>
                    act(a.id, () =>
                      call(
                        api.PUT('/addresses/{id}', {
                          params: { path: { id: a.id } },
                          body: { ...a, isDefault: true },
                        }),
                      ),
                    )
                  }
                />
              ) : null}
              <Button title={t.admin.edit} variant="secondary" onPress={() => setEditing(a.id)} />
              <Button
                title={t.addresses.remove}
                variant="danger"
                busy={busy === a.id}
                onPress={() =>
                  Alert.alert(t.addresses.remove, addressText(a), [
                    { text: t.mobile.common.cancel, style: 'cancel' },
                    {
                      text: t.addresses.remove,
                      style: 'destructive',
                      onPress: () =>
                        void act(a.id, () =>
                          api.DELETE('/addresses/{id}', { params: { path: { id: a.id } } }),
                        ),
                    },
                  ])
                }
              />
            </View>
          )}
        </Card>
      ))}
      {adding ? (
        <Card>
          <AddressForm
            defaultPincode={pincode}
            onSaved={() => {
              setAdding(false);
              void r.reload();
            }}
          />
        </Card>
      ) : (
        <Button title={t.checkout.addAddress} variant="secondary" onPress={() => setAdding(true)} />
      )}
    </Screen>
  );
}
