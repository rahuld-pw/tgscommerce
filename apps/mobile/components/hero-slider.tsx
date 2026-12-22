import { colors } from '@gk/ui-tokens';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { Schemas } from '../lib/api';
import { mediaUrl } from '../lib/config';
import { tap } from '../lib/haptics';
import { format, t } from '../lib/i18n';
import { appRouteForSitePath, istDate } from '../lib/logic';
import { GradientPanel, Icon } from './ui';

type Slide = Schemas['HomeSlide'];

/** Days and hours left on an offer, e.g. "3d 4h"; null once it has ended or is far away. */
function timeLeft(endsAt: string | null, now: number): string | null {
  if (!endsAt) return null;
  const ms = new Date(endsAt).getTime() - now;
  if (ms <= 0 || ms > 7 * 86_400_000) return null;
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h` : `${h}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
}

function open(link: string) {
  const route = appRouteForSitePath(link);
  if (route) router.push(route as never);
}

function SlideCard({ s, width }: { s: Slide; width: number }) {
  const img = mediaUrl(s.imageKey ?? s.product?.imageKey);
  const left = timeLeft(s.offer?.endsAt ?? null, Date.now());
  return (
    <Pressable
      testID="hero-slide"
      accessibilityRole="link"
      accessibilityLabel={s.title}
      onPress={() => {
        tap();
        open(s.link);
      }}
      style={{ width }}
    >
      <GradientPanel theme={s.theme}>
        <View className="min-h-36 flex-row items-center gap-3">
          <View className="flex-1 gap-2">
            {s.badge || s.offer ? (
              <Text className="self-start overflow-hidden rounded-full bg-white/25 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                {s.badge ?? s.offer?.label}
              </Text>
            ) : null}
            <Text className="text-2xl font-extrabold leading-7 text-white">{s.title}</Text>
            {s.subtitle ? (
              <Text numberOfLines={2} className="text-sm text-white/90">
                {s.subtitle}
              </Text>
            ) : null}
            <View className="flex-row items-center gap-3">
              <View className="flex-row items-center gap-1 self-start rounded-full bg-white px-4 py-2">
                <Text className="text-sm font-bold text-ink-900">
                  {s.ctaLabel ?? t.marketing.shop.shopNow}
                </Text>
                <Icon name="arrow-forward" size={14} color={colors.ink[900]} />
              </View>
              {left ? (
                <Text className="text-xs font-semibold text-white/90">
                  {format(t.marketing.shop.endsIn, { time: left })}
                </Text>
              ) : s.offer?.endsAt ? (
                <Text className="text-xs text-white/80">{istDate(s.offer.endsAt)}</Text>
              ) : null}
            </View>
          </View>
          {img ? (
            <Image
              source={{ uri: img }}
              className="h-28 w-28 rounded-2xl bg-white/20"
              resizeMode="cover"
            />
          ) : null}
        </View>
      </GradientPanel>
    </Pressable>
  );
}

/** Admin-managed hero slides (D-108), swiped or advanced every 5 s; a welcome panel if none. */
export function HeroSlider({ slides }: { slides: Slide[] }) {
  const { width: screen } = useWindowDimensions();
  const width = screen - 32;
  const ref = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);
  const touching = useRef(false);

  useEffect(() => {
    if (slides.length < 2) return;
    const id = setInterval(() => {
      if (touching.current) return;
      setIndex((i) => {
        const next = (i + 1) % slides.length;
        ref.current?.scrollTo({ x: next * (width + 12), animated: true });
        return next;
      });
    }, 5000);
    return () => clearInterval(id);
  }, [slides.length, width]);

  if (slides.length === 0)
    return (
      <GradientPanel testID="hero-welcome">
        <View className="min-h-32 justify-center gap-2">
          <Text className="text-2xl font-extrabold leading-7 text-white">
            {t.mobile.home.welcomeTitle}
          </Text>
          <Text className="text-sm text-white/90">{t.mobile.home.welcomeBody}</Text>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/booklists')}
            className="mt-1 flex-row items-center gap-1 self-start rounded-full bg-white px-4 py-2"
          >
            <Text className="text-sm font-bold text-ink-900">{t.mobile.home.booklists}</Text>
            <Icon name="arrow-forward" size={14} color={colors.ink[900]} />
          </Pressable>
        </View>
      </GradientPanel>
    );

  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    touching.current = false;
    setIndex(Math.round(e.nativeEvent.contentOffset.x / (width + 12)));
  };

  return (
    <View className="gap-2">
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={width + 12}
        decelerationRate="fast"
        contentContainerStyle={{ gap: 12 }}
        onScrollBeginDrag={() => (touching.current = true)}
        onMomentumScrollEnd={onEnd}
      >
        {slides.map((s) => (
          <SlideCard key={s.id} s={s} width={width} />
        ))}
      </ScrollView>
      {slides.length > 1 ? (
        <View className="flex-row justify-center gap-1.5">
          {slides.map((s, i) => (
            <View
              key={s.id}
              accessibilityLabel={format(t.marketing.shop.goToSlide, { n: i + 1 })}
              className={`h-1.5 rounded-full ${i === index ? 'w-6 bg-brand-600' : 'w-1.5 bg-ink-300'}`}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
