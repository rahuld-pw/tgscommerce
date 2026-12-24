import { useState } from 'react';
import { Text, View } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { istDateTime } from '../lib/logic';
import { useLoad } from '../lib/use-load';
import { Badge, Button, Card, Chips, Field, H2, Muted } from './ui';

const H = t.help;
type Topic = keyof typeof H.topics;
const TOPICS = Object.keys(H.topics) as Topic[];

/** Help with this order (D-174): threads with the store, a reply box and a new request. */
export function HelpCard({
  orderNo,
  shipments,
}: {
  orderNo: string;
  shipments: { id: string; shipmentNo: string }[];
}) {
  const r = useLoad(
    async () =>
      (await call(api.GET('/orders/{orderNo}/help', { params: { path: { orderNo } } }))).requests,
    [orderNo],
  );
  const [topic, setTopic] = useState<Topic | ''>('');
  const [shipmentId, setShipmentId] = useState(shipments[0]?.id ?? '');
  const [text, setText] = useState('');
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  if (r.loading || !r.data) return null;
  const threads = r.data;
  const live = threads.filter((x) => x.status !== 'resolved').length;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMessage(null);
    try {
      await fn();
      setMessage({ ok: true, text: ok });
      await r.reload();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  };
  const open = async () => {
    if (!topic) return;
    await run(async () => {
      await call(
        api.POST('/orders/{orderNo}/help', {
          params: { path: { orderNo } },
          body: { topic, message: text, shipmentId: shipmentId || null },
        }),
      );
      setText('');
      setTopic('');
    }, H.sent);
  };
  const reply = (requestId: string) =>
    run(async () => {
      await call(
        api.POST('/me/help/{requestId}/messages', {
          params: { path: { requestId } },
          body: { message: replies[requestId] ?? '' },
        }),
      );
      setReplies((p) => ({ ...p, [requestId]: '' }));
    }, H.sent);
  const solve = (requestId: string) =>
    run(
      () => call(api.POST('/me/help/{requestId}/resolve', { params: { path: { requestId } } })),
      H.solvedOk,
    );

  return (
    <Card testID="help-card">
      <H2>{H.title}</H2>
      <Muted>{H.intro}</Muted>
      {threads.map((x) => (
        <View key={x.id} className="gap-2 border-t border-ink-100 pt-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 font-semibold text-ink-900">
              {H.topics[x.topic]} · {format(H.requestNo, { no: x.requestNo })}
            </Text>
            <Badge
              label={H.status[x.status]}
              tone={
                x.status === 'answered' ? 'brand' : x.status === 'resolved' ? 'neutral' : 'warning'
              }
            />
          </View>
          {x.messages.map((m) => (
            <View
              key={m.id}
              className={`max-w-[85%] rounded-2xl px-3 py-2 ${m.fromStaff ? 'self-start bg-brand-50' : 'self-end bg-brand-600'}`}
            >
              <Text className={m.fromStaff ? 'text-ink-900' : 'text-white'}>{m.body}</Text>
              <Text
                className={`mt-1 text-[11px] ${m.fromStaff ? 'text-ink-500' : 'text-white/80'}`}
              >
                {m.author} · {istDateTime(m.createdAt)}
              </Text>
            </View>
          ))}
          <Field
            label={H.reply}
            value={replies[x.id] ?? ''}
            onChangeText={(v) => setReplies((p) => ({ ...p, [x.id]: v }))}
            multiline
            maxLength={2000}
          />
          <View className="flex-row flex-wrap gap-2">
            <Button
              title={H.replySend}
              variant="secondary"
              disabled={!(replies[x.id] ?? '').trim()}
              onPress={() => reply(x.id)}
            />
            {x.status !== 'resolved' ? (
              <Button title={H.solved} variant="ghost" onPress={() => solve(x.id)} />
            ) : null}
          </View>
        </View>
      ))}
      {live < 3 ? (
        <View className="gap-2 border-t border-ink-100 pt-2">
          {threads.length ? <Text className="font-semibold text-ink-900">{H.another}</Text> : null}
          <Text className="text-sm text-ink-700">{H.topic}</Text>
          <Chips
            options={TOPICS.map((k) => ({ value: k, label: H.topics[k] }))}
            value={topic}
            onChange={(v) => setTopic(v as Topic)}
          />
          {shipments.length > 1 ? (
            <>
              <Text className="text-sm text-ink-700">{H.shipment}</Text>
              <Chips
                options={shipments.map((s) => ({ value: s.id, label: s.shipmentNo }))}
                value={shipmentId}
                onChange={setShipmentId}
              />
            </>
          ) : null}
          <Field label={H.message} value={text} onChangeText={setText} multiline maxLength={2000} />
          <Button title={H.send} disabled={!topic || !text.trim()} onPress={open} />
        </View>
      ) : null}
      {message ? (
        <Text className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
          {message.text}
        </Text>
      ) : null}
    </Card>
  );
}
