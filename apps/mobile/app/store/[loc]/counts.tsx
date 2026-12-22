import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Muted,
  Screen,
} from '../../../components/ui';
import { api, call, errorText } from '../../../lib/api';
import { format, t } from '../../../lib/i18n';
import { istDateTime } from '../../../lib/logic';
import { useLoad, useReloadOnFocus } from '../../../lib/use-load';

export default function Counts() {
  const { loc } = useLocalSearchParams<{ loc: string }>();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = useLoad(
    async () =>
      (
        await call(
          api.GET('/staff/locations/{locationId}/counts', {
            params: { path: { locationId: loc } },
          }),
        )
      ).counts,
    [loc],
  );
  useReloadOnFocus(r.reload);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const { countId } = await call(
        api.POST('/staff/locations/{locationId}/counts', {
          params: { path: { locationId: loc } },
          body: { note: note.trim() || null },
        }),
      );
      setNote('');
      router.push(`/count/${countId}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Card>
        <Field label={t.mobile.store.countNote} value={note} onChangeText={setNote} />
        {error ? <ErrorBox message={error} /> : null}
        <Button title={t.mobile.store.startCount} busy={busy} onPress={() => void start()} />
      </Card>
      {r.loading && !r.data ? <Loading /> : null}
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {r.data?.length === 0 ? <Empty message={t.fulfilment.none} /> : null}
      {r.data?.map((c) => (
        <Link key={c.id} href={`/count/${c.id}`} asChild>
          <Pressable className="gap-1 rounded-2xl border border-ink-300/60 bg-surface p-4 active:bg-ink-100">
            <View className="flex-row items-center justify-between">
              <Text className="text-base font-semibold text-ink-900">
                {c.scopeNote ?? istDateTime(c.createdAt)}
              </Text>
              <Badge
                label={t.mobile.store.countStatus[c.status]}
                tone={c.status === 'draft' ? 'warning' : 'info'}
              />
            </View>
            <Muted>
              {format(t.mobile.store.countProgress, {
                counted: c.counted,
                items: c.items,
                variances: c.variances,
              })}
            </Muted>
          </Pressable>
        </Link>
      ))}
    </Screen>
  );
}
