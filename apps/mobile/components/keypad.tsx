import { Pressable, Text, View } from 'react-native';

/** Six-digit code entry with a large on-screen keypad (pickup desk, delivery OTP). */
export function CodeKeypad({
  value,
  onChange,
  length = 6,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  label: string;
}) {
  const press = (k: string) => {
    if (k === '⌫') onChange(value.slice(0, -1));
    else if (k === 'C') onChange('');
    else if (value.length < length) onChange(value + k);
  };
  return (
    <View className="gap-3" accessibilityLabel={label}>
      <View className="flex-row justify-center gap-2" accessibilityLiveRegion="polite">
        {Array.from({ length }, (_, i) => (
          <View
            key={i}
            className={`h-14 w-11 items-center justify-center rounded-md border-2 ${
              i === value.length ? 'border-brand-600' : 'border-ink-300'
            } bg-surface`}
          >
            <Text className="text-2xl font-bold text-ink-900">{value[i] ?? ''}</Text>
          </View>
        ))}
      </View>
      <View className="gap-2">
        {[
          ['1', '2', '3'],
          ['4', '5', '6'],
          ['7', '8', '9'],
          ['C', '0', '⌫'],
        ].map((row) => (
          <View key={row.join()} className="flex-row gap-2">
            {row.map((k) => (
              <Pressable
                key={k}
                accessibilityRole="button"
                accessibilityLabel={k === '⌫' ? 'Delete' : k === 'C' ? 'Clear' : k}
                onPress={() => press(k)}
                className="h-14 flex-1 items-center justify-center rounded-md bg-surface active:bg-brand-50"
              >
                <Text className="text-2xl text-ink-900">{k}</Text>
              </Pressable>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}
