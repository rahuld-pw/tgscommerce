import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ShipmentRow } from '../../../components/shipment-row';
import { Chips, Empty, ErrorBox, Field, Loading, Screen } from '../../../components/ui';
import { api, call } from '../../../lib/api';
import { t } from '../../../lib/i18n';
import { useLoad, useReloadOnFocus } from '../../../lib/use-load';

const FILTERS = [
  'open',
  'confirmed',
  'packing',
  'ready_for_pickup',
  'ready_to_ship',
  'out_for_delivery',
  'delivery_failed',
  'all',
] as const;

export default function Queue() {
  const { loc } = useLocalSearchParams<{ loc: string }>();
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('open');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const r = useLoad(
    async () =>
      (
        await call(
          api.GET('/staff/locations/{locationId}/shipments', {
            params: {
              path: { locationId: loc },
              query: { status, ...(search ? { q: search } : {}) },
            },
          }),
        )
      ).shipments,
    [loc, status, search],
  );
  useReloadOnFocus(r.reload);
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Chips
        options={FILTERS.map((f) => ({ value: f, label: t.fulfilment.filters[f] }))}
        value={status}
        onChange={setStatus}
      />
      <Field
        label={t.fulfilment.search}
        value={q}
        onChangeText={setQ}
        returnKeyType="search"
        autoCapitalize="characters"
        onSubmitEditing={() => setSearch(q.trim())}
      />
      {r.loading && !r.data ? <Loading /> : null}
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.length === 0 ? <Empty message={t.fulfilment.none} /> : null}
      {r.data?.map((s) => (
        <ShipmentRow key={s.id} s={s} href={`/shipment/${s.id}`} />
      ))}
    </Screen>
  );
}
