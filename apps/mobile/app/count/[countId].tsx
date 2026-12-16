import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { Badge, Button, Card, ErrorBox, Loading, Muted, Notice, Screen } from '../../components/ui';
import { api, call, errorText } from '../../lib/api';
import { format, t } from '../../lib/i18n';
import { useLoad } from '../../lib/use-load';

export default function CountScreen() {
  const { countId } = useLocalSearchParams<{ countId: string }>();
  const r = useLoad(
    async () => call(api.GET('/staff/counts/{countId}', { params: { path: { countId } } })),
    [countId],
  );
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const lines = Object.entries(edits).map(([itemId, v]) => ({
      itemId,
      countedQty: v.trim() === '' ? null : Number(v),
    }));
    if (lines.some((l) => l.countedQty != null && !Number.isInteger(l.countedQty)))
      return setError('Enter whole numbers');
    setBusy(true);
    setError(null);
    try {
      r.setData(
        await call(
          api.PUT('/staff/counts/{countId}/lines', {
            params: { path: { countId } },
            body: { lines },
          }),
        ),
      );
      setEdits({});
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    Alert.alert(t.mobile.store.submitCount, t.mobile.store.submitConfirm, [
      { text: t.mobile.common.cancel, style: 'cancel' },
      {
        text: t.mobile.store.submitCount,
        onPress: () =>
          void call(api.POST('/staff/counts/{countId}/submit', { params: { path: { countId } } }))
            .then(r.setData)
            .catch((e) => setError(errorText(e))),
      },
    ]);

  if (r.loading && !r.data) return <Loading />;
  const d = r.data;
  if (!d)
    return (
      <Screen>
        <ErrorBox message={r.error ?? t.common.error} onRetry={r.reload} />
      </Screen>
    );
  const dirty = Object.keys(edits).length > 0;
  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: d.count.scopeNote ?? t.mobile.store.counts }} />
      <Card>
        <Badge label={t.mobile.store.countStatus[d.count.status]} tone="info" />
        <Muted>
          {format(t.mobile.store.countProgress, {
            counted: d.count.counted,
            items: d.count.items,
            variances: d.count.variances,
          })}
        </Muted>
        {d.count.status === 'submitted' ? <Notice message={t.mobile.store.approveOnWeb} /> : null}
      </Card>
      {error ? <ErrorBox message={error} /> : null}
      {d.items.map((i) => (
        <View
          key={i.id}
          testID="count-line"
          className="flex-row items-center gap-3 rounded-lg bg-surface p-3"
        >
          <View className="flex-1">
            <Text className="text-sm font-semibold text-ink-900">{i.skuCode}</Text>
            <Muted>{i.productName}</Muted>
            <Muted>
              {format(t.mobile.store.systemQty, { n: i.systemQty })}
              {i.variance ? ` · ${i.variance > 0 ? '+' : ''}${i.variance}` : ''}
            </Muted>
          </View>
          <TextInput
            accessibilityLabel={`${i.skuCode} counted`}
            editable={d.can.edit}
            keyboardType="number-pad"
            value={edits[i.id] ?? (i.countedQty == null ? '' : String(i.countedQty))}
            onChangeText={(v) => setEdits({ ...edits, [i.id]: v.replace(/\D/g, '') })}
            className="h-12 w-20 rounded-md border border-ink-300 bg-surface text-center text-lg"
          />
        </View>
      ))}
      {d.can.edit ? (
        <>
          <Button
            title={t.mobile.store.saveCounts}
            busy={busy}
            disabled={!dirty}
            onPress={() => void save()}
          />
          <Button
            title={t.mobile.store.submitCount}
            variant="secondary"
            disabled={dirty || d.count.counted < d.count.items}
            onPress={submit}
          />
        </>
      ) : null}
    </Screen>
  );
}
