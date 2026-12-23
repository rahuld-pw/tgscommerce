import { formatInr } from '@gk/api-client';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { useLoad } from '../lib/use-load';
import { Badge, Button, Card, Chips, H2, Muted } from './ui';

const X = t.exchanges;

const differenceText = (paise: number) =>
  paise > 0
    ? format(X.pay, { amount: formatInr(paise) })
    : paise < 0
      ? format(X.credit, { amount: formatInr(-paise) })
      : X.same;

/** Swap a delivered uniform for another size at a store (D-167); prices come from the server. */
export function ExchangeCard({ orderNo }: { orderNo: string }) {
  const r = useLoad(
    async () =>
      (await call(api.GET('/orders/{orderNo}/exchanges', { params: { path: { orderNo } } }))).plan,
    [orderNo],
  );
  const [picks, setPicks] = useState<
    Record<string, { size?: string; store?: string; qty: string }>
  >({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const plan = r.data;
  if (r.loading || !plan || (!plan.items.length && !plan.exchanges.length)) return null;

  const pick = (id: string) => picks[id] ?? { qty: '1' };
  const set = (id: string, v: Partial<{ size: string; store: string; qty: string }>) =>
    setPicks((p) => ({ ...p, [id]: { ...pick(id), ...v } }));

  const request = async (orderItemId: string) => {
    const p = pick(orderItemId);
    const item = plan.items.find((i) => i.orderItemId === orderItemId)!;
    const toSkuId =
      p.size ?? item.sizes.find((s) => Object.values(s.free).some((n) => n > 0))?.skuId;
    const locationId = p.store ?? plan.stores[0]?.id;
    if (!toSkuId || !locationId) return;
    setMessage(null);
    try {
      const res = await call(
        api.POST('/orders/{orderNo}/exchanges', {
          params: { path: { orderNo } },
          body: { orderItemId, toSkuId, locationId, quantity: Number(p.qty) },
        }),
      );
      setMessage({ ok: true, text: format(X.requested, { date: istDate(res.holdUntil) }) });
      await r.reload();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  };
  const cancel = async (exchangeId: string) => {
    try {
      await call(
        api.POST('/me/exchanges/{exchangeId}/cancel', { params: { path: { exchangeId } } }),
      );
      setMessage({ ok: true, text: X.cancelled });
      await r.reload();
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  };

  return (
    <Card testID="exchange-card">
      <H2>{X.title}</H2>
      {plan.stores.length
        ? plan.items.map((item) => {
            const p = pick(item.orderItemId);
            const sizes = item.sizes.filter((s) => Object.values(s.free).some((n) => n > 0));
            const size = p.size ?? sizes[0]?.skuId;
            const chosen = item.sizes.find((s) => s.skuId === size);
            return (
              <View key={item.orderItemId} className="gap-2 border-t border-ink-100 pt-2">
                <Text className="font-semibold text-ink-900">
                  {item.productName} · {item.fromLabel}
                </Text>
                <Muted>{format(X.hint, { date: istDate(item.until) })}</Muted>
                <Text className="text-sm text-ink-700">{X.size}</Text>
                <Chips
                  options={sizes.map((s) => ({ value: s.skuId, label: s.label }))}
                  value={size ?? ''}
                  onChange={(v) => set(item.orderItemId, { size: v })}
                />
                {chosen ? (
                  <Muted>{differenceText(chosen.diffPerUnitPaise * Number(p.qty))}</Muted>
                ) : null}
                <Text className="text-sm text-ink-700">{X.store}</Text>
                <Chips
                  options={plan.stores.map((s) => ({ value: s.id, label: s.name }))}
                  value={p.store ?? plan.stores[0]!.id}
                  onChange={(v) => set(item.orderItemId, { store: v })}
                />
                {item.maxQty > 1 ? (
                  <>
                    <Text className="text-sm text-ink-700">{X.qty}</Text>
                    <Chips
                      options={Array.from({ length: item.maxQty }, (_, i) => ({
                        value: String(i + 1),
                        label: String(i + 1),
                      }))}
                      value={p.qty}
                      onChange={(v) => set(item.orderItemId, { qty: v })}
                    />
                  </>
                ) : null}
                <Button
                  title={X.submit}
                  variant="secondary"
                  onPress={() => request(item.orderItemId)}
                />
              </View>
            );
          })
        : null}
      {message ? (
        <Text className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
          {message.text}
        </Text>
      ) : null}
      {plan.exchanges.map((x) => (
        <View key={x.id} className="gap-1 border-t border-ink-100 pt-2">
          <View className="flex-row items-center justify-between gap-2">
            <Text className="flex-1 font-semibold text-ink-900">
              {x.productName}:{' '}
              {format(X.swap, { from: x.fromLabel, to: x.toLabel, qty: x.quantity })}
            </Text>
            <Badge
              label={X.statuses[x.status]}
              tone={x.status === 'completed' ? 'success' : 'info'}
            />
          </View>
          <Muted>
            {x.exchangeNo} · {x.storeName}
            {x.status === 'requested' && x.holdUntil
              ? ` · ${format(X.holdUntil, { date: istDate(x.holdUntil) })}`
              : ''}
          </Muted>
          {x.status === 'requested' && x.differencePaise > 0 ? (
            <Text className="font-semibold text-ink-900">
              {format(X.payAtStore, { amount: formatInr(x.differencePaise) })}
            </Text>
          ) : null}
          {x.creditCode ? (
            <Text className="rounded-md bg-green-50 p-2 text-emerald-700" selectable>
              {format(X.creditNote, { amount: formatInr(-x.differencePaise), code: x.creditCode })}{' '}
              {X.creditNoteHint}
            </Text>
          ) : null}
          {x.status === 'requested' ? (
            <Button title={X.cancel} variant="secondary" onPress={() => cancel(x.id)} />
          ) : null}
        </View>
      ))}
    </Card>
  );
}
