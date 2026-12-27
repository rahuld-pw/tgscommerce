import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ProductCard } from '../components/product-card';
import {
  Empty,
  ErrorBox,
  Field,
  GradientPanel,
  H2,
  Icon,
  Loading,
  Muted,
  Screen,
  shadow,
} from '../components/ui';
import { api, call } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { gradeLabel } from '../lib/logic';
import { TILE_TONES } from '../lib/themes';
import { useLoad } from '../lib/use-load';

const F = t.discover.finder;

/** Kit finder (D-187): school → class → its lists and kits, from `GET /kit-finder`. */
export default function KitFinder() {
  const { pincode } = useLocation();
  const [school, setSchool] = useState<string | null>(null);
  const [grade, setGrade] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const schools = useLoad(async () => (await call(api.GET('/schools'))).schools, []);
  const step = useLoad(
    async () =>
      school
        ? call(
            api.GET('/kit-finder', {
              params: {
                query: {
                  school,
                  ...(grade !== null ? { grade } : {}),
                  ...(pincode ? { pincode } : {}),
                },
              },
            }),
          )
        : null,
    [school, grade, pincode],
  );
  const needle = q.trim().toLowerCase();
  const shown = (schools.data ?? []).filter(
    (s) => !needle || `${s.name} ${s.city}`.toLowerCase().includes(needle),
  );

  return (
    <Screen>
      <Stack.Screen options={{ title: F.title }} />
      <GradientPanel theme="accent" testID="finder-hero">
        <Text className="text-3xl">🎒</Text>
        <Text className="text-2xl font-extrabold text-white">{F.title}</Text>
        <Text className="text-sm text-white/85">{F.intro}</Text>
      </GradientPanel>

      {!school ? (
        <>
          <H2>{`1 · ${F.step1}`}</H2>
          <Field label={F.searchSchool} value={q} onChangeText={setQ} />
          {schools.error ? <ErrorBox message={schools.error} onRetry={schools.reload} /> : null}
          {schools.loading && !schools.data ? <Loading /> : null}
          <View className="gap-2" testID="finder-schools">
            {shown.map((s, i) => {
              const tone = TILE_TONES[i % TILE_TONES.length]!;
              return (
                <Pressable
                  key={s.id}
                  onPress={() => setSchool(s.slug)}
                  style={shadow}
                  className="flex-row items-center gap-3 rounded-2xl bg-surface p-4 active:bg-ink-100"
                >
                  <View
                    style={{ backgroundColor: tone.bg }}
                    className="h-10 w-10 items-center justify-center rounded-xl"
                  >
                    <Icon name="school" size={20} color={tone.fg} />
                  </View>
                  <View className="flex-1">
                    <Text className="font-bold text-ink-900">{s.name}</Text>
                    <Text className="text-xs text-ink-500">{s.city}</Text>
                  </View>
                  <Icon name="chevron-forward" size={18} color="#8a837e" />
                </Pressable>
              );
            })}
          </View>
          {schools.data && !shown.length ? <Empty icon="search" message={F.noSchools} /> : null}
        </>
      ) : null}

      {school && step.data ? (
        <>
          <Pressable
            onPress={() => {
              setSchool(null);
              setGrade(null);
            }}
            className="flex-row items-center gap-2 self-start rounded-full bg-ink-100 px-3 py-1.5"
          >
            <Icon name="school" size={14} color="#57534e" />
            <Text className="text-sm font-semibold text-ink-700">
              {step.data.school.name} · {F.change}
            </Text>
          </Pressable>
          <H2>{`2 · ${F.step2}`}</H2>
          {step.data.classes.length ? (
            <View className="flex-row flex-wrap gap-2" testID="finder-classes">
              {step.data.classes.map((c, i) => {
                const tone = TILE_TONES[i % TILE_TONES.length]!;
                const on = c.grade === grade;
                return (
                  <Pressable
                    key={c.grade}
                    onPress={() => setGrade(c.grade)}
                    style={[{ backgroundColor: on ? tone.fg : tone.bg }, shadow]}
                    className="w-[31%] items-center gap-1 rounded-2xl py-4"
                  >
                    <Text
                      className="text-base font-extrabold"
                      style={{ color: on ? '#fff' : tone.fg }}
                    >
                      {gradeLabel(c.grade)}
                    </Text>
                    <Text className="text-xs" style={{ color: on ? '#fff' : tone.fg }}>
                      {format(F.items, { n: c.lists + c.kits })}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Empty icon="school" message={F.noClasses} />
          )}
        </>
      ) : null}
      {school && step.loading ? <Loading /> : null}
      {step.error ? <ErrorBox message={step.error} onRetry={step.reload} /> : null}

      {school && grade !== null && step.data?.grade === grade ? (
        <View className="gap-3" testID="finder-result">
          <H2>{`3 · ${F.step3}`}</H2>
          {!step.data.lists.length && !step.data.kits.length ? (
            <Empty icon="document-text-outline" message={F.nothing} />
          ) : null}
          {step.data.lists.map((l) => (
            <Pressable
              key={l.id}
              onPress={() => router.push(`/booklists/${l.id}`)}
              style={shadow}
              className="gap-1 rounded-2xl bg-surface p-4 active:bg-ink-100"
            >
              <Text className="text-xs font-semibold uppercase text-brand-700">{F.booklist}</Text>
              <Text className="text-base font-bold text-ink-900">{l.title}</Text>
              <Muted>{`${l.academicYear} · ${format(F.items, { n: l.itemCount })}`}</Muted>
              <Text className="pt-1 text-sm font-semibold text-brand-700">{F.viewList} →</Text>
            </Pressable>
          ))}
          {step.data.kits.length ? (
            <>
              <H2>{F.kits}</H2>
              <View className="flex-row flex-wrap justify-between gap-y-3">
                {step.data.kits.map((p) => (
                  <ProductCard key={p.id} p={p} />
                ))}
              </View>
            </>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
