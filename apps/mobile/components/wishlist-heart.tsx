import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { api, call, errorText } from '../lib/api';
import { tap } from '../lib/haptics';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';
import { Icon } from './ui';

const W = t.wishlist;

/** Save the product to the family wishlist, or remove it (D-181). */
export function WishlistHeart({ productId }: { productId: string }) {
  const { user } = useSession();
  const r = useLoad(
    async () =>
      user ? (await call(api.GET('/me/wishlist', { params: { query: {} } }))).groups : [],
    [user?.userId, productId],
  );
  const item = r.data?.find((g) => g.childId === null)?.items.find((i) => i.id === productId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saved = !!item;
  const toggle = async () => {
    if (!user) return router.push('/login');
    setBusy(true);
    setError(null);
    try {
      if (item)
        await call(
          api.DELETE('/me/wishlist/{itemId}', {
            params: { path: { itemId: item.wishlistItemId } },
          }),
        );
      else await call(api.POST('/me/wishlist', { body: { productId } }));
      tap();
      r.refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Pressable
      testID="wishlist-heart"
      accessibilityRole="button"
      accessibilityState={{ selected: saved, busy }}
      accessibilityLabel={saved ? W.remove : W.save}
      onPress={toggle}
      disabled={busy}
      className="flex-row items-center gap-1.5 self-start rounded-full bg-surface px-3 py-2"
    >
      <Icon name={saved ? 'heart' : 'heart-outline'} color={saved ? '#e11d48' : undefined} />
      <Text className="text-sm font-medium text-ink-700">{saved ? W.saved : W.save}</Text>
      {error ? <Text className="text-xs text-rose-700">{error}</Text> : null}
    </Pressable>
  );
}
