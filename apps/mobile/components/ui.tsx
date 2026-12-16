import { formatInr } from '@gk/api-client';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { t } from '../lib/i18n';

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
  if (!scroll) return <View className="flex-1 bg-ink-100 p-4">{children}</View>;
  return (
    <ScrollView
      className="flex-1 bg-ink-100"
      contentContainerClassName="gap-3 p-4 pb-12"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return (
    <View testID={testID} className="gap-2 rounded-lg border border-ink-300 bg-surface p-4">
      {children}
    </View>
  );
}

export function H1({ children }: { children: React.ReactNode }) {
  return <Text className="text-xl font-bold text-ink-900">{children}</Text>;
}
export function H2({ children }: { children: React.ReactNode }) {
  return <Text className="text-base font-semibold text-ink-900">{children}</Text>;
}
export function Muted({ children }: { children: React.ReactNode }) {
  return <Text className="text-sm text-ink-500">{children}</Text>;
}
export function Body({ children }: { children: React.ReactNode }) {
  return <Text className="text-sm text-ink-700">{children}</Text>;
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const variants: Record<Variant, { box: string; text: string }> = {
  primary: { box: 'bg-brand-600 active:bg-brand-700', text: 'text-white' },
  secondary: { box: 'border border-ink-300 bg-surface active:bg-ink-100', text: 'text-ink-900' },
  danger: { box: 'bg-danger', text: 'text-white' },
  ghost: { box: '', text: 'text-brand-700' },
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  busy,
  testID,
}: {
  title: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
}) {
  const v = variants[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={onPress}
      className={`min-h-12 flex-row items-center justify-center gap-2 rounded-md px-4 ${v.box} ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      {busy ? <ActivityIndicator color={variant === 'primary' ? '#fff' : undefined} /> : null}
      <Text className={`text-base font-semibold ${v.text}`}>{title}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  ...input
}: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  return (
    <View className="gap-1">
      <Text className="text-sm font-medium text-ink-700">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor="#78716c"
        className="min-h-12 rounded-md border border-ink-300 bg-surface px-3 text-base text-ink-900"
        {...input}
      />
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
    <Text className={`self-start overflow-hidden rounded-full px-2 py-0.5 text-xs ${tones[tone]}`}>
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
    <View className="gap-0.5">
      <View className="flex-row items-baseline gap-2">
        <Text className="text-base font-bold text-ink-900">{formatInr(paise)}</Text>
        {off > 0 ? (
          <Text className="text-xs text-ink-500 line-through">{formatInr(mrpPaise!)}</Text>
        ) : null}
        {off > 0 ? <Text className="text-xs font-semibold text-success">{off}% off</Text> : null}
      </View>
      {label ? <Badge label={label} tone="brand" /> : null}
    </View>
  );
}

export function Loading() {
  return (
    <View className="flex-1 items-center justify-center p-8">
      <ActivityIndicator size="large" />
    </View>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View
      accessibilityRole="alert"
      className="gap-2 rounded-md border border-red-200 bg-red-50 p-3"
    >
      <Text className="text-sm text-danger">{message}</Text>
      {onRetry ? <Button title={t.common.retry} variant="secondary" onPress={onRetry} /> : null}
    </View>
  );
}

export function Notice({ message, tone = 'info' }: { message: string; tone?: 'info' | 'success' }) {
  return (
    <View
      className={`rounded-md border p-3 ${
        tone === 'success' ? 'border-green-200 bg-green-50' : 'border-blue-200 bg-blue-50'
      }`}
    >
      <Text className={`text-sm ${tone === 'success' ? 'text-success' : 'text-info'}`}>
        {message}
      </Text>
    </View>
  );
}

export function Empty({ message }: { message: string }) {
  return (
    <View className="items-center p-8">
      <Text className="text-center text-sm text-ink-500">{message}</Text>
    </View>
  );
}

export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="text-sm text-ink-500">{label}</Text>
      <Text className="flex-shrink text-right text-sm text-ink-900">{value}</Text>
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
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
      {options.map((o) => (
        <Pressable
          key={o.value}
          accessibilityRole="button"
          accessibilityState={{ selected: o.value === value }}
          onPress={() => onChange(o.value)}
          className={`rounded-full border px-3 py-2 ${
            o.value === value ? 'border-brand-600 bg-brand-50' : 'border-ink-300 bg-surface'
          }`}
        >
          <Text className={o.value === value ? 'text-brand-700' : 'text-ink-700'}>{o.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
