import { formatInr } from '@gk/api-client';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { Icon, shadow } from './ui';

const D = t.discover.deal;
const pad = (n: number) => String(n).padStart(2, '0');

/** Deal of the day with a countdown (D-187). Price and end time come from the server. */
export function DealCard({ deal }: { deal: Schemas['DealOfDay'] }) {
  const end = new Date(deal.endsAt).getTime();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.floor((end - now) / 1000));
  const p = deal.product;
  const price = p.offer?.pricePaise ?? p.pricePaise;
  const pct = p.mrpPaise > price ? Math.round(((p.mrpPaise - price) / p.mrpPaise) * 100) : 0;
  return (
    <Pressable
      testID="deal-of-day"
      accessibilityRole="link"
      onPress={() => router.push(p.type === 'kit' ? `/kit/${p.slug}` : `/product/${p.slug}`)}
      style={shadow}
      className="gap-3 rounded-3xl bg-ink-900 p-5 active:opacity-90"
    >
      <View className="flex-row items-center gap-1.5 self-start rounded-full bg-white/10 px-3 py-1">
        <Icon name="flame" size={14} color="#fcd34d" />
        <Text className="text-xs font-bold uppercase text-amber-300">{D.title}</Text>
      </View>
      <Text numberOfLines={2} className="text-xl font-extrabold text-white">
        {p.name}
      </Text>
      <View className="flex-row items-baseline gap-2">
        <Text className="text-3xl font-extrabold text-amber-300">{formatInr(price)}</Text>
        {p.mrpPaise > price ? (
          <Text className="text-white/60 line-through">{formatInr(p.mrpPaise)}</Text>
        ) : null}
        {pct > 0 ? (
          <Text className="text-sm font-bold text-emerald-300">{format(D.off, { pct })}</Text>
        ) : null}
      </View>
      <View className="flex-row items-center gap-2">
        <Text className="text-xs font-semibold uppercase text-white/60">{D.endsIn}</Text>
        {[
          [Math.floor(left / 3600), D.hours],
          [Math.floor((left % 3600) / 60), D.minutes],
          [left % 60, D.seconds],
        ].map(([v, u]) => (
          <View
            key={u as string}
            className="flex-row items-baseline rounded-lg bg-white/10 px-2 py-1"
          >
            <Text className="font-mono text-lg font-extrabold text-white">{pad(v as number)}</Text>
            <Text className="text-xs text-white/60">{u as string}</Text>
          </View>
        ))}
      </View>
    </Pressable>
  );
}
