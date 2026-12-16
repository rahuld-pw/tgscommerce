import { Link } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import type { Schemas } from '../lib/api';
import { mediaUrl } from '../lib/config';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { Price } from './ui';

export function badgeText(b: Schemas['AvailabilityBadge'] | null): string | null {
  if (!b) return null;
  if (b.kind === 'pickup')
    return b.when === 'today'
      ? t.catalog.pickupToday
      : b.when === 'tomorrow'
        ? t.catalog.pickupTomorrow
        : format(t.catalog.pickupOn, { date: istDate(b.date) });
  return b.etaMinDays === b.etaMaxDays
    ? format(t.catalog.deliveryInExact, { n: b.etaMinDays })
    : format(t.catalog.deliveryIn, { min: b.etaMinDays, max: b.etaMaxDays });
}

export function ProductCard({ p }: { p: Schemas['ProductCard'] }) {
  const img = mediaUrl(p.imageKey);
  const price = p.offer?.pricePaise ?? p.pricePaise;
  const badge = badgeText(p.badge);
  return (
    <Link href={p.type === 'kit' ? `/kit/${p.slug}` : `/product/${p.slug}`} asChild>
      <Pressable
        testID="product-card"
        className="w-[48%] gap-2 rounded-lg border border-ink-300 bg-surface p-3"
      >
        <View className="aspect-square items-center justify-center rounded-md bg-ink-100">
          {img ? (
            <Image source={{ uri: img }} className="h-full w-full rounded-md" resizeMode="cover" />
          ) : (
            <Text className="text-3xl">{p.type === 'kit' ? '🎒' : '📘'}</Text>
          )}
        </View>
        <Text numberOfLines={2} className="text-sm font-medium text-ink-900">
          {p.name}
        </Text>
        <Price paise={price} mrpPaise={p.mrpPaise} label={p.offer?.label} />
        {badge ? <Text className="text-xs text-success">{badge}</Text> : null}
      </Pressable>
    </Link>
  );
}
