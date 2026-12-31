import Ionicons from '@expo/vector-icons/Ionicons';
import { formatInr } from '@gk/api-client';
import { colors } from '@gk/ui-tokens';
import { LinearGradient } from 'expo-linear-gradient';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { tap } from '../lib/haptics';
import { Ambient } from './ambient';
import { t } from '../lib/i18n';
import { GRADIENTS, type Theme } from '../lib/themes';

/**
 * The app's design kit. Soft canvas, white rounded cards with a light shadow, saffron primary
 * actions, Ionicons. Screens use only these pieces, so the look changes in one place.
 */

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function Icon({
  name,
  size = 20,
  color = colors.ink[700],
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return <Ionicons name={name} size={size} color={color} accessibilityElementsHidden />;
}

/** A soft shadow that works on iOS and Android. */
export const shadow = {
  shadowColor: '#1c1917',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

/**
 * Frosted glass for white cards (D-208): see-through white with a bright top edge over the
 * ambient glow. No blur, so long lists stay cheap. Android draws elevation shadows through
 * see-through views, so it gets a hairline edge instead.
 */
export const glass = Platform.select({
  ios: {
    ...shadow,
    shadowOpacity: 0.08,
    backgroundColor: 'rgba(255,255,255,0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.75)',
    borderTopColor: 'rgba(255,255,255,0.98)',
    borderBottomColor: 'rgba(28,25,23,0.06)',
  },
  default: {
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.8)',
    borderTopColor: '#ffffff',
    borderBottomColor: 'rgba(28,25,23,0.08)',
    elevation: 0,
  },
});

/** Space a screen keeps free under its content: the floating glass tab bar (shop tabs only). */
export const TabBarSpace = createContext(0);

export function Screen({
  children,
  refreshing,
  onRefresh,
  scroll = true,
}: {
  children: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  scroll?: boolean;
}) {
  const space = useContext(TabBarSpace);
  if (!scroll)
    return (
      <View className="flex-1 bg-canvas">
        <Ambient />
        <View className="flex-1 p-4" style={{ paddingBottom: 16 + space }}>
          {children}
        </View>
      </View>
    );
  return (
    <View className="flex-1 bg-canvas">
      <Ambient />
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-4 p-4"
        contentContainerStyle={{ paddingBottom: 64 + space }}
        scrollIndicatorInsets={{ bottom: space }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={!!refreshing}
              onRefresh={onRefresh}
              tintColor={colors.brand[600]}
              colors={[colors.brand[600]]}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </View>
  );
}

export function Card({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return (
    <View testID={testID} style={glass} className="gap-3 rounded-2xl p-4">
      {children}
    </View>
  );
}

export function H1({ children }: { children: React.ReactNode }) {
  return <Text className="text-2xl font-extrabold tracking-tight text-ink-900">{children}</Text>;
}
export function H2({ children }: { children: React.ReactNode }) {
  return <Text className="text-lg font-bold tracking-tight text-ink-900">{children}</Text>;
}
export function Muted({ children }: { children: React.ReactNode }) {
  return <Text className="text-sm leading-5 text-ink-500">{children}</Text>;
}
export function Body({ children }: { children: React.ReactNode }) {
  return <Text className="text-sm leading-5 text-ink-700">{children}</Text>;
}

/** Section title with an optional "See all" link on the right. */
export function SectionHeader({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View className="mt-1 flex-row items-end justify-between">
      <H2>{title}</H2>
      {action && onAction ? (
        <Pressable accessibilityRole="link" onPress={onAction} hitSlop={8}>
          <Text className="text-sm font-semibold text-brand-600">
            {action} <Text className="text-brand-600">›</Text>
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const variants: Record<Variant, { box: string; text: string; icon: string }> = {
  primary: { box: 'bg-brand-600 active:bg-brand-700', text: 'text-white', icon: '#ffffff' },
  secondary: {
    box: 'border border-ink-300 bg-surface active:bg-ink-100',
    text: 'text-ink-900',
    icon: colors.ink[900],
  },
  danger: { box: 'bg-danger active:opacity-90', text: 'text-white', icon: '#ffffff' },
  ghost: { box: 'active:bg-brand-50', text: 'text-brand-700', icon: colors.brand[700] },
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  testID,
  icon,
}: {
  title: string;
  /** May return a promise: the button then shows a spinner and ignores taps until it settles. */
  onPress: () => void | Promise<unknown>;
  variant?: Variant;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  icon?: IconName;
}) {
  const v = variants[variant];
  const [running, setRunning] = useState(false);
  const locked = useRef(false);
  const isBusy = busy || running;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || isBusy, busy: isBusy }}
      disabled={disabled || isBusy}
      onPress={() => {
        // One tap at a time: a second tap while the first is still working does nothing.
        if (locked.current || busy) return;
        tap();
        const r = onPress();
        if (r && typeof (r as Promise<unknown>).then === 'function') {
          locked.current = true;
          setRunning(true);
          void (r as Promise<unknown>)
            .catch(() => undefined)
            .finally(() => {
              locked.current = false;
              setRunning(false);
            });
        }
      }}
      style={variant === 'primary' && !disabled ? shadow : undefined}
      className={`min-h-12 flex-row items-center justify-center gap-2 rounded-xl px-4 ${v.box} ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      {isBusy ? (
        <ActivityIndicator color={v.icon} />
      ) : icon ? (
        <Icon name={icon} size={18} color={v.icon} />
      ) : null}
      <Text className={`text-base font-semibold ${v.text}`}>{title}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  icon,
  ...input
}: TextInputProps & {
  label: string;
  hint?: string;
  error?: string | null;
  icon?: IconName;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View className="gap-1.5">
      <Text className="text-sm font-semibold text-ink-700">{label}</Text>
      <View
        className={`min-h-12 flex-row items-center gap-2 rounded-xl border px-3 ${
          error
            ? 'border-danger bg-red-50'
            : focused
              ? 'border-brand-500 bg-surface'
              : 'border-ink-300 bg-surface'
        }`}
      >
        {icon ? <Icon name={icon} size={18} color={colors.ink[500]} /> : null}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor="#8a837e"
          className="min-h-12 flex-1 text-base text-ink-900"
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
        />
      </View>
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
      {!error && hint ? <Text className="text-xs text-ink-500">{hint}</Text> : null}
    </View>
  );
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';
}) {
  const tones = {
    neutral: 'bg-ink-100 text-ink-700',
    success: 'bg-green-100 text-success',
    warning: 'bg-amber-100 text-warning',
    danger: 'bg-red-100 text-danger',
    info: 'bg-blue-100 text-info',
    brand: 'bg-brand-100 text-brand-700',
  };
  return (
    <Text
      className={`self-start overflow-hidden rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}
    >
      {label}
    </Text>
  );
}

export function Price({
  paise,
  mrpPaise,
  label,
}: {
  paise: number;
  mrpPaise?: number | null;
  label?: string | null;
}) {
  const off = mrpPaise && mrpPaise > paise ? Math.round(((mrpPaise - paise) / mrpPaise) * 100) : 0;
  return (
    <View className="gap-1">
      <View className="flex-row flex-wrap items-baseline gap-x-2">
        <Text className="text-lg font-extrabold text-ink-900">{formatInr(paise)}</Text>
        {off > 0 ? (
          <Text className="text-xs text-ink-500 line-through">{formatInr(mrpPaise!)}</Text>
        ) : null}
        {off > 0 ? <Text className="text-xs font-bold text-success">{off}% off</Text> : null}
      </View>
      {label ? <Badge label={label} tone="brand" /> : null}
    </View>
  );
}

/** A grey block that pulses while content loads. */
export function Skeleton({ className = '' }: { className?: string }) {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.5, duration: 700, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View style={{ opacity: pulse }} className={`rounded-xl bg-ink-300/60 ${className}`} />
  );
}

/** Placeholder grid for product listings. */
export function GridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <View
      className="flex-row flex-wrap justify-between gap-y-3"
      accessibilityLabel={t.common.loading}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} className="w-[48%] gap-2 rounded-2xl bg-surface p-3">
          <Skeleton className="aspect-square w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-10 w-full" />
        </View>
      ))}
    </View>
  );
}

export function Loading() {
  return (
    <View className="flex-1 gap-4 bg-canvas p-4" accessibilityLabel={t.common.loading}>
      <Skeleton className="h-40 w-full rounded-3xl" />
      <Skeleton className="h-5 w-2/3" />
      <GridSkeleton />
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View
      accessibilityRole="alert"
      className="gap-3 rounded-2xl border border-red-200 bg-red-50 p-4"
    >
      <View className="flex-row items-start gap-2">
        <Icon name="alert-circle" size={20} color={colors.danger} />
        <Text className="flex-1 text-sm leading-5 text-danger">{message}</Text>
      </View>
      {onRetry ? (
        <Button title={t.common.retry} icon="refresh" variant="secondary" onPress={onRetry} />
      ) : null}
    </View>
  );
}

export function Notice({ message, tone = 'info' }: { message: string; tone?: 'info' | 'success' }) {
  const ok = tone === 'success';
  return (
    <View
      className={`flex-row items-start gap-2 rounded-2xl border p-4 ${
        ok ? 'border-green-200 bg-green-50' : 'border-blue-200 bg-blue-50'
      }`}
    >
      <Icon
        name={ok ? 'checkmark-circle' : 'information-circle'}
        size={20}
        color={ok ? colors.success : colors.info}
      />
      <Text className={`flex-1 text-sm leading-5 ${ok ? 'text-success' : 'text-info'}`}>
        {message}
      </Text>
    </View>
  );
}

export function Empty({
  message,
  icon = 'file-tray-outline',
}: {
  message: string;
  icon?: IconName;
}) {
  return (
    <View className="items-center gap-3 p-8">
      <View className="h-16 w-16 items-center justify-center rounded-full bg-brand-50">
        <Icon name={icon} size={30} color={colors.brand[600]} />
      </View>
      <Text className="text-center text-sm leading-5 text-ink-500">{message}</Text>
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="text-sm text-ink-500">{label}</Text>
      <Text className="flex-shrink text-right text-sm font-medium text-ink-900">{value}</Text>
    </View>
  );
}

/** Horizontal choice chips (filters, modes). */
export function Chips<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 pr-2"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(o.value);
            }}
            className={`rounded-full border px-4 py-2 ${
              on ? 'border-brand-600 bg-brand-600' : 'border-ink-300 bg-surface active:bg-ink-100'
            }`}
          >
            <Text className={`text-sm font-semibold ${on ? 'text-white' : 'text-ink-700'}`}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A coloured gradient panel: home hero, booklist and rewards headers. */
export function GradientPanel({
  theme = 'brand',
  children,
  testID,
}: {
  theme?: Theme;
  children: React.ReactNode;
  testID?: string;
}) {
  return (
    <LinearGradient
      testID={testID}
      colors={[...GRADIENTS[theme]]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[{ borderRadius: 24, overflow: 'hidden' }, shadow]}
    >
      {/* Soft circles give the panel depth without an image. */}
      <View className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
      <View className="absolute -bottom-12 right-16 h-28 w-28 rounded-full bg-white/10" />
      <View className="gap-2 p-5">{children}</View>
    </LinearGradient>
  );
}

/** A big tappable shortcut: icon in a tinted circle, a title and an optional line under it. */
export function ActionTile({
  icon,
  title,
  subtitle,
  onPress,
  tone = { bg: colors.brand[50], fg: colors.brand[700] },
  testID,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
  tone?: { bg: string; fg: string };
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      style={glass}
      className="flex-row items-center gap-3 rounded-2xl p-4 active:opacity-80"
    >
      <View
        style={{ backgroundColor: tone.bg }}
        className="h-11 w-11 items-center justify-center rounded-xl"
      >
        <Icon name={icon} size={22} color={tone.fg} />
      </View>
      <View className="flex-1">
        <Text className="text-base font-semibold text-ink-900">{title}</Text>
        {subtitle ? <Text className="text-xs text-ink-500">{subtitle}</Text> : null}
      </View>
      <Icon name="chevron-forward" size={18} color={colors.ink[500]} />
    </Pressable>
  );
}
