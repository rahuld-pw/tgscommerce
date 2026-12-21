import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { errorText } from '../lib/api';
import { quickCart, useCartQuantity } from '../lib/cart-quantities';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';

/** "Add" on a product card; − n + once the item is in the cart (D-110). */
export function QuickAdd({ skuId, name }: { skuId: string; name: string }) {
  const qty = useCartQuantity(skuId);
  const { pincode, mode } = useLocation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (op: 'add' | 'remove') => {
    setBusy(true);
    setError(null);
    try {
      await quickCart(skuId, op, pincode, mode);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-1">
      {qty === 0 ? (
        <Pressable
          testID="quick-add"
          accessibilityRole="button"
          accessibilityLabel={format(t.catalog.quickAddLabel, { name })}
          disabled={busy}
          onPress={() => void run('add')}
          className="min-h-10 flex-row items-center justify-center gap-1 rounded-md border border-brand-600 bg-brand-50 active:bg-brand-100"
        >
          {busy ? <ActivityIndicator /> : null}
          <Text className="font-semibold text-brand-700">+ {t.catalog.quickAdd}</Text>
        </Pressable>
      ) : (
        <View
          testID="quick-stepper"
          className="min-h-10 flex-row items-center justify-between rounded-md bg-brand-600"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={format(t.catalog.decrease, { name })}
            disabled={busy}
            onPress={() => void run('remove')}
            className="min-h-10 w-10 items-center justify-center rounded-md active:bg-brand-700"
          >
            <Text className="text-lg font-bold text-white">−</Text>
          </Pressable>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text testID="quick-qty" className="text-sm font-bold text-white">
              {format(t.catalog.inCart, { n: qty })}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={format(t.catalog.increase, { name })}
            disabled={busy}
            onPress={() => void run('add')}
            className="min-h-10 w-10 items-center justify-center rounded-md active:bg-brand-700"
          >
            <Text className="text-lg font-bold text-white">+</Text>
          </Pressable>
        </View>
      )}
      {error ? <Text className="text-center text-xs text-danger">{error}</Text> : null}
    </View>
  );
}
