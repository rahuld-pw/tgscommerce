import { Stack } from 'expo-router';
import { useState } from 'react';
import { AddressForm, addressText } from '../components/address-form';
import { Badge, Body, Button, Card, Empty, ErrorBox, H2, Loading, Screen } from '../components/ui';
import { api, call } from '../lib/api';
import { t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { useLoad } from '../lib/use-load';

export default function Addresses() {
  const { pincode } = useLocation();
  const [adding, setAdding] = useState(false);
  const r = useLoad(async () => (await call(api.GET('/addresses'))).addresses, []);
  if (r.loading && !r.data) return <Loading />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: t.mobile.account.addresses }} />
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.length === 0 && !adding ? <Empty message={t.checkout.noAddress} /> : null}
      {r.data?.map((a) => (
        <Card key={a.id}>
          <H2>{a.label ?? a.name}</H2>
          {a.isDefault ? <Badge label="Default" tone="brand" /> : null}
          <Body>
            {a.name} · {a.phone}
          </Body>
          <Body>{addressText(a)}</Body>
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
