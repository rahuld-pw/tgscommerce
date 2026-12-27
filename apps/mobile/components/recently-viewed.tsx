import { router } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { t } from '../lib/i18n';
import { clearViewed, useRecent } from '../lib/recent';
import { Icon, SectionHeader, shadow } from './ui';

/** Chips back to the products the shopper opened last (D-187). */
export function RecentlyViewed({ exclude }: { exclude?: string }) {
  const list = useRecent().filter((x) => x.slug !== exclude);
  if (!list.length) return null;
  return (
    <>
      <SectionHeader
        title={t.discover.recent.title}
        action={t.discover.recent.clear}
        onAction={() => void clearViewed()}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-2 pb-2 pr-2"
        testID="recently-viewed"
      >
        {list.map((x) => (
          <Pressable
            key={x.slug}
            accessibilityRole="link"
            onPress={() => router.push(x.kit ? `/kit/${x.slug}` : `/product/${x.slug}`)}
            style={shadow}
            className="max-w-56 flex-row items-center gap-2 rounded-full bg-surface px-4 py-2.5 active:bg-ink-100"
          >
            <Icon name="time-outline" size={16} color="#8a837e" />
            <Text numberOfLines={1} className="text-sm font-semibold text-ink-900">
              {x.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </>
  );
}
