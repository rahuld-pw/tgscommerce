import { Stack } from 'expo-router';
import { ShipmentRow } from '../../components/shipment-row';
import { StaffMenu } from '../../components/staff-menu';
import { Empty, ErrorBox, H2, Loading, Screen } from '../../components/ui';
import { api, call } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useLoad, useReloadOnFocus } from '../../lib/use-load';

const OPEN = ['confirmed', 'packing', 'out_for_delivery', 'rescheduled', 'delivery_failed'];

export default function Drops() {
  const r = useLoad(async () => (await call(api.GET('/agent/drops'))).drops, []);
  useReloadOnFocus(r.reload);
  const open = r.data?.filter((d) => OPEN.includes(d.status)) ?? [];
  const finished = r.data?.filter((d) => !OPEN.includes(d.status)) ?? [];
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: t.agent.dashboard, headerRight: () => <StaffMenu /> }} />
      {r.loading && !r.data ? <Loading /> : null}
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data && open.length === 0 ? <Empty message={t.agent.none} /> : null}
      {open.map((d) => (
        <ShipmentRow key={d.id} s={d} href={`/agent/${d.id}`} />
      ))}
      {finished.length ? <H2>{t.mobile.agent.finished}</H2> : null}
      {finished.map((d) => (
        <ShipmentRow key={d.id} s={d} href={`/agent/${d.id}`} />
      ))}
    </Screen>
  );
}
