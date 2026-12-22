import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import type { Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { Badge, Muted } from './ui';

export function ShipmentRow({ s, href }: { s: Schemas['FulfilmentRow']; href: string }) {
  return (
    <Link href={href as never} asChild>
      <Pressable
        testID="shipment-row"
        className="gap-1 rounded-2xl border border-ink-300/60 bg-surface p-4 active:bg-ink-100"
      >
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-base font-semibold text-ink-900">{s.shipmentNo}</Text>
          <Badge label={t.orders.shipmentStatus[s.status]} tone="info" />
        </View>
        <Muted>
          {t.fulfilment.modes[s.mode]} · {s.customerName} ·{' '}
          {format(t.orders.items, { n: s.itemCount })}
        </Muted>
        {s.collectBy ? (
          <Muted>{format(t.fulfilment.collectBy, { date: istDate(s.collectBy) })}</Muted>
        ) : null}
        {s.mode === 'own_delivery' ? (
          <Muted>
            {t.fulfilment.agent}: {s.agentName ?? t.fulfilment.noAgent}
          </Muted>
        ) : null}
      </Pressable>
    </Link>
  );
}
