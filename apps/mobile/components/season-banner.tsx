import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { api, call, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { appRouteForSitePath } from '../lib/logic';
import { Button, GradientPanel } from './ui';

const S = t.season;

/** Back-to-school countdown (D-191), from `GET /season`. */
export function SeasonBanner() {
  const [season, setSeason] = useState<Schemas['SeasonView'] | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    call(api.GET('/season'))
      .then((r) => setSeason(r.season))
      .catch(() => setSeason(null));
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!season) return null;
  const left = Math.max(0, Date.parse(`${season.startsOn}T00:00:00+05:30`) - now);
  const parts = [
    [Math.floor(left / 86_400_000), S.units.days],
    [Math.floor(left / 3_600_000) % 24, S.units.hours],
    [Math.floor(left / 60_000) % 60, S.units.mins],
    [Math.floor(left / 1000) % 60, S.units.secs],
  ] as const;
  const route = appRouteForSitePath(season.path);
  return (
    <GradientPanel theme="sky">
      <Text className="text-xs font-bold uppercase tracking-widest text-white/80">
        {season.name}
      </Text>
      <Text className="text-2xl font-extrabold text-white">
        {left === 0 ? S.today : format(S.daysTo, { n: parts[0][0] })}
      </Text>
      {season.message ? <Text className="text-sm text-white/85">{season.message}</Text> : null}
      <View className="my-2 flex-row gap-2">
        {parts.map(([n, unit]) => (
          <View key={unit} className="min-w-14 items-center rounded-2xl bg-white/20 px-2 py-2">
            <Text className="text-xl font-extrabold text-white">{String(n).padStart(2, '0')}</Text>
            <Text className="text-[10px] font-semibold uppercase text-white/80">{unit}</Text>
          </View>
        ))}
      </View>
      {route ? (
        <Button title={S.cta} variant="secondary" onPress={() => router.push(route as never)} />
      ) : null}
    </GradientPanel>
  );
}
