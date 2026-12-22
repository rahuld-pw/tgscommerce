import { Link, Redirect, Stack } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { StaffMenu } from '../../components/staff-menu';
import { Empty, ErrorBox, H1, Loading, Muted, Screen } from '../../components/ui';
import { api, call } from '../../lib/api';
import { t } from '../../lib/i18n';
import { useLoad } from '../../lib/use-load';

export default function StorePicker() {
  const r = useLoad(async () => (await call(api.GET('/staff/locations'))).locations, []);
  if (r.loading && !r.data) return <Loading />;
  if (r.data?.length === 1) return <Redirect href={`/store/${r.data[0]!.id}`} />;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: t.mobile.modes.store, headerRight: () => <StaffMenu /> }} />
      <H1>{t.mobile.store.chooseStore}</H1>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.length === 0 ? <Empty message={t.mobile.store.noStores} /> : null}
      {r.data?.map((l) => (
        <Link key={l.id} href={`/store/${l.id}`} asChild>
          <Pressable
            testID="store-card"
            className="gap-1 rounded-2xl border border-ink-300/60 bg-surface p-4 active:bg-ink-100"
          >
            <Text className="text-base font-semibold text-ink-900">
              {l.code} · {l.name}
            </Text>
            <Muted>{l.city}</Muted>
          </Pressable>
        </Link>
      ))}
    </Screen>
  );
}
