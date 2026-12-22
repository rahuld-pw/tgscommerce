import { Link } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import type { Schemas } from '../lib/api';
import { mediaUrl } from '../lib/config';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { QuickAdd } from './quick-add';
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

/** A product in a grid (`width` 48 %) or a horizontal row (fixed width). */
export function ProductCard({
  p,
  width = 'w-[48%]',
}: {
  p: Schemas['ProductCard'];
  width?: string;
}) {
  const img = mediaUrl(p.imageKey);
  const price = p.offer?.pricePaise ?? p.pricePaise;
  const badge = badgeText(p.badge);
  const href = p.type === 'kit' ? `/kit/${p.slug}` : `/product/${p.slug}`;
  return (
    <View
      testID="product-card"
      className={`${width} gap-2 rounded-lg border border-ink-300 bg-surface p-3`}
    >
      <Link href={href} asChild>
        <Pressable className="gap-2">
          <View className="aspect-square items-center justify-center rounded-md bg-ink-100">
            {img ? (
              <Image
                source={{ uri: img }}
                className="h-full w-full rounded-md"
                resizeMode="cover"
              />
            ) : (
              <Text className="text-3xl">{p.type === 'kit' ? '🎒' : '📘'}</Text>
            )}
          </View>
          {p.ownBrand ? (
            <Text className="self-start rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">
              {t.growth.ownBrand}
            </Text>
          ) : null}
          <Text numberOfLines={2} className="text-sm font-medium text-ink-900">
            {p.name}
          </Text>
          <Price paise={price} mrpPaise={p.mrpPaise} label={p.offer?.label} />
          {badge ? <Text className="text-xs text-success">{badge}</Text> : null}
        </Pressable>
      </Link>
      {p.quickAddSkuId ? (
        <QuickAdd skuId={p.quickAddSkuId} name={p.name} />
      ) : (
        <Link href={href} asChild>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={format(t.catalog.chooseOptionsLabel, { name: p.name })}
            className="min-h-10 items-center justify-center rounded-md border border-ink-300 active:bg-ink-100"
          >
            <Text className="font-semibold text-ink-700">
              {p.type === 'kit' ? t.catalog.viewKit : t.catalog.chooseOptions}
            </Text>
          </Pressable>
        </Link>
      )}
    </View>
  );
}
