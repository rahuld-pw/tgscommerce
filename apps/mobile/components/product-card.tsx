import { Link } from 'expo-router';
import { Image, Pressable, Text, View } from 'react-native';
import type { Schemas } from '../lib/api';
import { mediaUrl } from '../lib/config';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { QuickAdd } from './quick-add';
import { colors } from '@gk/ui-tokens';
import { Icon, Price, shadow } from './ui';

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
  sponsor,
}: {
  p: Schemas['ProductCard'];
  width?: string;
  /** Set for promoted products (D-108): shows the "Promoted" label. */
  sponsor?: string | null | false;
}) {
  const img = mediaUrl(p.imageKey);
  const price = p.offer?.pricePaise ?? p.pricePaise;
  const badge = badgeText(p.badge);
  const href = p.type === 'kit' ? `/kit/${p.slug}` : `/product/${p.slug}`;
  const off = p.mrpPaise > price ? Math.round(((p.mrpPaise - price) / p.mrpPaise) * 100) : 0;
  return (
    <View
      testID="product-card"
      style={shadow}
      className={`${width} gap-2 rounded-2xl bg-surface p-2.5`}
    >
      <Link href={href} asChild>
        <Pressable className="gap-2 active:opacity-80">
          <View className="aspect-square items-center justify-center overflow-hidden rounded-xl bg-brand-50">
            {img ? (
              <Image source={{ uri: img }} className="h-full w-full" resizeMode="cover" />
            ) : (
              <Icon
                name={p.type === 'kit' ? 'bag-handle' : 'book'}
                size={40}
                color={colors.brand[300]}
              />
            )}
            {off >= 5 ? (
              <View className="absolute left-2 top-2 rounded-full bg-success px-2 py-0.5">
                <Text className="text-[11px] font-bold text-white">−{off}%</Text>
              </View>
            ) : null}
            {p.ownBrand ? (
              <View className="absolute bottom-2 left-2 rounded-full bg-brand-600 px-2 py-0.5">
                <Text className="text-[11px] font-bold text-white">{t.growth.ownBrand}</Text>
              </View>
            ) : null}
          </View>
          {sponsor !== undefined && sponsor !== false ? (
            <Text className="text-[11px] font-semibold uppercase tracking-wide text-accent-600">
              {sponsor
                ? format(t.marketing.shop.sponsoredBy, { name: sponsor })
                : t.marketing.shop.sponsored}
            </Text>
          ) : null}
          <Text numberOfLines={2} className="min-h-10 text-sm font-semibold leading-5 text-ink-900">
            {p.name}
          </Text>
          <Price paise={price} mrpPaise={p.mrpPaise} label={p.offer?.label} />
          {badge ? (
            <View className="flex-row items-center gap-1">
              <Icon
                name={p.badge?.kind === 'pickup' ? 'storefront-outline' : 'rocket-outline'}
                size={13}
                color={colors.success}
              />
              <Text numberOfLines={1} className="flex-1 text-xs font-medium text-success">
                {badge}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </Link>
      {p.quickAddSkuId ? (
        <QuickAdd skuId={p.quickAddSkuId} name={p.name} />
      ) : (
        <Link href={href} asChild>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={format(t.catalog.chooseOptionsLabel, { name: p.name })}
            className="min-h-10 items-center justify-center rounded-xl border border-ink-300 active:bg-ink-100"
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
