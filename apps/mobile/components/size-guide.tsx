import { Text, View } from 'react-native';
import { api, call, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';
import { Chips } from './ui';

const G = t.sizeGuide;
type Suggestion = Schemas['SizeSuggestion'];

/** Sizes suggested from past orders (D-172); tapping one chooses it. */
export function SizeGuide({
  slug,
  skus,
  chosenSkuId,
  onChoose,
}: {
  slug: string;
  skus: { id: string; options: Record<string, string> }[];
  chosenSkuId: string;
  onChoose: (options: Record<string, string>) => void;
}) {
  const signedIn = !!useSession().user;
  const r = useLoad(
    async (): Promise<Suggestion[]> =>
      signedIn
        ? (await call(api.GET('/products/{slug}/size-guide', { params: { path: { slug } } })))
            .suggestions
        : [],
    [signedIn, slug],
  );
  const hints = r.data ?? [];
  if (!hints.length) return null;
  return (
    <View className="gap-2 rounded-2xl bg-brand-50 p-3" testID="size-guide">
      <Text className="font-semibold text-brand-700">{G.title}</Text>
      {hints.map((h) => (
        <Text key={h.skuId} className="text-sm text-ink-700">
          {format(h.stepUp ? G.stepUp : G.same, {
            from: h.fromSize,
            product: h.fromProduct,
            month: new Date(h.boughtOn).toLocaleDateString('en-IN', {
              month: 'short',
              year: 'numeric',
            }),
            size: h.size,
          })}
        </Text>
      ))}
      <Chips
        options={hints.map((h) => ({ value: h.skuId, label: format(G.choose, { size: h.size }) }))}
        value={hints.some((h) => h.skuId === chosenSkuId) ? chosenSkuId : ''}
        onChange={(id) => {
          const s = skus.find((x) => x.id === id);
          if (s) onChoose(s.options);
        }}
      />
      <Text className="text-xs text-ink-500">{G.note}</Text>
    </View>
  );
}
