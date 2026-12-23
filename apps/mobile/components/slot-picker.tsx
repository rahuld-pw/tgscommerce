import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { format, t } from '../lib/i18n';
import { istDate, istDateTime } from '../lib/logic';
import { useLoad } from '../lib/use-load';
import { Button, Chips, ErrorBox, H2, Muted, Notice } from './ui';

const PICKUP = t.growth.slots;
const DELIVERY = {
  ...PICKUP,
  title: t.deliverySlots.title,
  hint: t.deliverySlots.hint,
  booked: t.deliverySlots.booked,
  change: t.deliverySlots.change,
  none: t.deliverySlots.none,
  saved: t.deliverySlots.bookedSaved,
};

/** Pickup time booking for one pickup shipment (D-129); hidden when the store has no slots. */
export function SlotPicker({
  shipmentId,
  kind = 'pickup',
}: {
  shipmentId: string;
  /** Delivery windows (D-165) use the same picker; `time` is then the window. */
  kind?: 'pickup' | 'delivery';
}) {
  const s = kind === 'delivery' ? DELIVERY : PICKUP;
  const opts = { params: { path: { shipmentId } } };
  const r = useLoad(
    async () =>
      (
        await call(
          kind === 'delivery'
            ? api.GET('/me/shipments/{shipmentId}/delivery-slots', opts)
            : api.GET('/me/shipments/{shipmentId}/slots', opts),
        )
      ).plan,
    [shipmentId, kind],
  );
  const plan = r.data;
  const days = useMemo(() => [...new Set(plan?.slots.map((x) => x.date) ?? [])], [plan]);
  const [day, setDay] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!plan?.enabled) return null;
  const booked = plan.slots.find((x) => x.startsAt === plan.bookedAt);
  const bookedWindow = booked ? `${istDate(booked.date)} · ${booked.time}` : null;
  const shownDay = day ?? days[0] ?? null;
  const book = async (startsAt: string) => {
    setBusy(startsAt);
    setError(null);
    try {
      const res = await call(
        kind === 'delivery'
          ? api.POST('/me/shipments/{shipmentId}/delivery-slots', { ...opts, body: { startsAt } })
          : api.POST('/me/shipments/{shipmentId}/slots', { ...opts, body: { startsAt } }),
      );
      r.setData(res.plan);
      setChanging(false);
      setNotice(s.saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View
      testID={kind === 'delivery' ? 'delivery-slot-picker' : 'slot-picker'}
      className="gap-2 rounded-md border border-brand-200 bg-brand-50 p-3"
    >
      <H2>{s.title}</H2>
      {notice ? <Notice tone="success" message={notice} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {plan.bookedAt && !changing ? (
        <>
          <Text testID="slot-booked" className="text-base font-semibold text-ink-900">
            {format(s.booked, {
              when:
                kind === 'delivery'
                  ? (bookedWindow ?? istDateTime(plan.bookedAt))
                  : istDateTime(plan.bookedAt),
            })}
          </Text>
          {plan.slots.length ? (
            <Button title={s.change} variant="secondary" onPress={() => setChanging(true)} />
          ) : null}
        </>
      ) : plan.slots.length === 0 ? (
        <Muted>{s.none}</Muted>
      ) : (
        <>
          <Muted>{s.hint}</Muted>
          <Chips
            options={days.map((d) => ({ value: d, label: istDate(d) }))}
            value={shownDay ?? ''}
            onChange={setDay}
          />
          <View className="flex-row flex-wrap gap-2">
            {plan.slots
              .filter((x) => x.date === shownDay)
              .map((x) => {
                const full = x.remaining <= 0;
                return (
                  <Pressable
                    key={x.startsAt}
                    testID="slot"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: full || !!busy }}
                    disabled={full || !!busy}
                    onPress={() => void book(x.startsAt)}
                    className={`min-w-20 items-center rounded-lg border px-3 py-2 ${
                      full ? 'border-ink-200 bg-ink-100 opacity-60' : 'border-brand-600 bg-surface'
                    }`}
                  >
                    <Text className="text-base font-semibold text-ink-900">{x.time}</Text>
                    <Text className="text-xs text-ink-500">
                      {busy === x.startsAt
                        ? '…'
                        : full
                          ? s.full
                          : format(s.left, { n: x.remaining })}
                    </Text>
                  </Pressable>
                );
              })}
          </View>
        </>
      )}
    </View>
  );
}
