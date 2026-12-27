import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Share, Text, View } from 'react-native';
import { api, call, errorText, type Schemas } from '../lib/api';
import { success } from '../lib/haptics';
import { format, t } from '../lib/i18n';
import { istDate } from '../lib/logic';
import { Button, Card, H2, Muted } from './ui';
import { formatInr } from '@gk/api-client';

const P = t.discover.prizes;
type Prize = Schemas['PrizeView'];

export function prizeTitle(p: Prize): string {
  if (p.kind === 'flat') return format(P.prizeFlat, { amount: Math.round(p.value / 100) });
  if (p.kind === 'percent') return format(P.prizePercent, { pct: p.value / 100 });
  return p.label;
}

/** A won prize: its title, the code (selectable, shareable) and its terms. */
export function PrizeCode({ prize }: { prize: Prize }) {
  if (prize.kind === 'none' || !prize.code)
    return <Text className="text-center text-lg font-bold text-ink-700">{P.lost}</Text>;
  const date = prize.endsAt ? istDate(prize.endsAt) : null;
  return (
    <View className="items-center gap-2" testID="prize-code">
      <Text className="text-2xl font-extrabold text-ink-900">{prizeTitle(prize)}</Text>
      <Text className="text-xs font-semibold uppercase text-ink-500">{P.code}</Text>
      <Text
        selectable
        onPress={() => void Share.share({ message: prize.code! })}
        className="rounded-xl border-2 border-dashed border-brand-400 bg-brand-50 px-4 py-2 font-mono text-lg font-bold text-brand-800"
      >
        {prize.code}
      </Text>
      {date ? (
        <Text className="text-center text-xs text-ink-500">
          {prize.minOrderPaise > 0
            ? format(P.validTill, { date, min: formatInr(prize.minOrderPaise) })
            : format(P.validTillAny, { date })}
        </Text>
      ) : null}
    </View>
  );
}

/** Scratch card on the first order (D-187): tap to reveal; the server picks the prize. */
export function ScratchCard({ orderNo }: { orderNo: string }) {
  const [state, setState] = useState<Schemas['ScratchStatus'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void call(api.GET('/orders/{orderNo}/scratch', { params: { path: { orderNo } } }))
      .then(setState)
      .catch(() => undefined);
  }, [orderNo]);
  if (!state?.eligible) return null;
  const reveal = async () => {
    try {
      const r = await call(
        api.POST('/orders/{orderNo}/scratch', { params: { path: { orderNo } } }),
      );
      setState({ eligible: true, prize: r.prize });
      success();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Card testID="scratch-card">
      <H2>🎟️ {P.scratchTitle}</H2>
      <Muted>{P.scratchIntro}</Muted>
      {state.prize ? (
        <PrizeCode prize={state.prize} />
      ) : (
        <Button title={P.scratchButton} icon="gift" onPress={reveal} testID="scratch-reveal" />
      )}
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
    </Card>
  );
}

/** One spin of the wheel (D-187), on the Rewards screen while admins have it on. */
export function SpinCard() {
  const [state, setState] = useState<Schemas['SpinStatus'] | null>(null);
  const [won, setWon] = useState<Prize | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    void call(api.GET('/prizes/spin'))
      .then(setState)
      .catch(() => undefined);
  }, []);
  if (!state?.enabled && !state?.played) return null;
  const shown = won ?? state.played;
  const spin = async () => {
    setError(null);
    try {
      const r = await call(api.POST('/prizes/spin'));
      const n = state.segments.length || 1;
      const seg = 360 / n;
      const target = 360 * 5 + (360 - (r.index * seg + seg / 2));
      await new Promise<void>((done) =>
        Animated.timing(turn, {
          toValue: target,
          duration: 3200,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start(() => done()),
      );
      setWon(r.prize);
      success();
    } catch (e) {
      setError(errorText(e));
    }
  };
  const rotate = turn.interpolate({ inputRange: [0, 360], outputRange: ['0deg', '360deg'] });
  const COLORS = [
    '#ea7a12',
    '#6366f1',
    '#10b981',
    '#f43f5e',
    '#0ea5e9',
    '#f59e0b',
    '#8b5cf6',
    '#14b8a6',
  ];
  return (
    <Card testID="spin-card">
      <H2>🎡 {P.spinTitle}</H2>
      <Muted>{P.spinIntro}</Muted>
      {shown ? (
        <PrizeCode prize={shown} />
      ) : (
        <>
          <View className="items-center py-2">
            <Text className="text-2xl">▼</Text>
            <Animated.View
              style={{ transform: [{ rotate }] }}
              className="h-56 w-56 overflow-hidden rounded-full border-4 border-amber-200"
            >
              {state.segments.map((label, i) => {
                const n = state.segments.length;
                return (
                  <View
                    key={i}
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      top: 0,
                      bottom: 0,
                      alignItems: 'center',
                      transform: [{ rotate: `${(i * 360) / n + 180 / n}deg` }],
                    }}
                  >
                    <View
                      style={{ backgroundColor: COLORS[i % COLORS.length] }}
                      className="mt-1 rounded-full px-2 py-1"
                    >
                      <Text className="text-[11px] font-extrabold text-white">{label}</Text>
                    </View>
                  </View>
                );
              })}
              <View className="absolute left-[88px] top-[88px] h-10 w-10 items-center justify-center rounded-full bg-white">
                <Text>🎁</Text>
              </View>
            </Animated.View>
          </View>
          <Button title={P.spinButton} icon="sync" onPress={spin} testID="spin-button" />
        </>
      )}
      {error ? <Text className="text-sm text-danger">{error}</Text> : null}
    </Card>
  );
}

/** Prize coupons won (Rewards screen). */
export function MyPrizes() {
  const [list, setList] = useState<(Prize & { used: boolean })[] | null>(null);
  useEffect(() => {
    void call(api.GET('/me/prizes'))
      .then((r) => setList(r.prizes))
      .catch(() => undefined);
  }, []);
  if (!list?.length) return null;
  return (
    <Card testID="my-prizes">
      <H2>{P.myPrizes}</H2>
      {list.map((p) => (
        <View
          key={p.code ?? p.label}
          className={`rounded-2xl bg-amber-50 p-3 ${p.used ? 'opacity-50' : ''}`}
        >
          <PrizeCode prize={p} />
        </View>
      ))}
    </Card>
  );
}
