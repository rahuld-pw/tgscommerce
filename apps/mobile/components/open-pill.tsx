import { Text, View } from 'react-native';
import type { Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';

const S = t.stores;

export function OpenPill({ open }: { open: Schemas['OpenState'] }) {
  const sub = open.open
    ? format(S.closesAt, { time: open.until ?? '' })
    : open.until
      ? format(S.opensAt, { time: open.until })
      : open.nextDay
        ? format(S.opensDay, { day: S.days[open.nextDay] })
        : null;
  return (
    <View
      className={`flex-row items-center gap-2 self-start rounded-full px-3 py-1 ${open.open ? 'bg-emerald-50' : 'bg-ink-100'}`}
    >
      <View className={`h-2 w-2 rounded-full ${open.open ? 'bg-emerald-500' : 'bg-ink-500'}`} />
      <Text className={`text-sm font-semibold ${open.open ? 'text-emerald-800' : 'text-ink-700'}`}>
        {open.open ? S.openNow : S.closed}
        {sub ? ` · ${sub}` : ''}
      </Text>
    </View>
  );
}
