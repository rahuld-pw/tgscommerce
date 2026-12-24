import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { success } from '../lib/haptics';
import { format, t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';
import { Button, Card, ErrorBox, Field, H2, Icon, Muted, Notice } from './ui';

const R = t.reviews;
const AMBER = '#f59e0b';

export function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const r = Math.round(value * 2) / 2;
  return (
    <View
      className="flex-row"
      accessible
      accessibilityLabel={format(R.outOf, { avg: value.toFixed(1) })}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Icon
          key={n}
          size={size}
          color={AMBER}
          name={r >= n ? 'star' : r >= n - 0.5 ? 'star-half' : 'star-outline'}
        />
      ))}
    </View>
  );
}

/** Ratings, reviews and the review form for buyers, on the product screen (D-182). */
export function Reviews({ slug }: { slug: string }) {
  const r = useLoad(
    async () =>
      call(api.GET('/products/{slug}/reviews', { params: { path: { slug }, query: {} } })),
    [slug],
  );
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const d = r.data;
  if (!d) return null;
  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await call(
        api.POST('/products/{slug}/reviews', {
          params: { path: { slug } },
          body: { rating, title, body },
        }),
      );
      success();
      setMsg({ ok: true, text: R.submitted });
      r.refresh();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card testID="reviews">
      <H2>{R.title}</H2>
      {d.summary.count ? (
        <View className="flex-row items-center gap-2">
          <Text className="text-3xl font-extrabold text-ink-900">
            {d.summary.average?.toFixed(1)}
          </Text>
          <View>
            <Stars value={d.summary.average ?? 0} />
            <Muted>
              {d.summary.count === 1 ? R.count1 : format(R.count, { n: d.summary.count })}
            </Muted>
          </View>
        </View>
      ) : (
        <Muted>{R.none}</Muted>
      )}
      {d.items.map((it) => (
        <View key={it.id} className="gap-1 border-t border-ink-100 pt-2">
          <View className="flex-row items-center gap-2">
            <Stars value={it.rating} size={14} />
            {it.title ? <Text className="font-semibold text-ink-900">{it.title}</Text> : null}
          </View>
          {it.body ? <Text className="text-sm text-ink-700">{it.body}</Text> : null}
          <Muted>
            {it.authorName} · {R.verified}
          </Muted>
        </View>
      ))}
      {d.me.mine ? (
        <Muted>
          {R.yours}:{' '}
          {d.me.mine.status === 'rejected'
            ? format(R.yourStatus.rejected, { reason: d.me.mine.rejectReason ?? '' })
            : R.yourStatus[d.me.mine.status]}
        </Muted>
      ) : d.me.canReview ? (
        <View className="gap-2 border-t border-ink-100 pt-2">
          <Text className="font-semibold text-ink-900">{R.write}</Text>
          <View className="flex-row gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityState={{ selected: rating === n }}
                accessibilityLabel={n === 1 ? R.star1 : format(R.stars, { n })}
                onPress={() => setRating(n)}
              >
                <Icon name={rating >= n ? 'star' : 'star-outline'} size={30} color={AMBER} />
              </Pressable>
            ))}
          </View>
          <Field label={R.titleField} value={title} onChangeText={setTitle} maxLength={120} />
          <Field
            label={R.body}
            hint={R.bodyHint}
            value={body}
            onChangeText={setBody}
            multiline
            maxLength={2000}
          />
          <Button title={R.submit} busy={busy} disabled={!rating} onPress={submit} />
        </View>
      ) : d.me.reason === 'sign_in' ? (
        <Button title={R.signIn} variant="secondary" onPress={() => router.push('/login')} />
      ) : (
        <Muted>{R.notReceived}</Muted>
      )}
      {msg ? (
        msg.ok ? (
          <Notice tone="success" message={msg.text} />
        ) : (
          <ErrorBox message={msg.text} />
        )
      ) : null}
    </Card>
  );
}
