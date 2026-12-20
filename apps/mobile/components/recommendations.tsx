import { ScrollView, View } from 'react-native';
import { api, call, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';
import { ProductCard } from './product-card';
import { H2, Muted } from './ui';

/**
 * "Frequently bought together", "Related products" and "Similar products" under a product or kit
 * (D-109). Picks and prices come from `GET /products/{slug}/recommendations`; on error the rows
 * just do not show.
 */
export function Recommendations({
  slug,
  pincode,
  categoryName,
}: {
  slug: string;
  pincode: string | null;
  categoryName: string;
}) {
  const r = useLoad(
    async () =>
      call(
        api.GET('/products/{slug}/recommendations', {
          params: { path: { slug }, query: pincode ? { pincode } : {} },
        }),
      ),
    [slug, pincode],
  );
  const rec = r.data?.recommendations;
  if (!rec) return null;
  return (
    <View className="gap-5">
      <Rail
        testID="frequently-bought"
        title={t.catalog.frequentlyBought}
        hint={t.catalog.frequentlyBoughtHint}
        items={rec.crossSell}
      />
      <Rail
        testID="related-products"
        title={t.catalog.relatedProducts}
        hint={t.catalog.relatedHint}
        items={rec.related}
      />
      <Rail
        testID="similar-products"
        title={t.catalog.similarProducts}
        hint={format(t.catalog.similarHint, { category: categoryName })}
        items={rec.similar}
      />
    </View>
  );
}

function Rail({
  testID,
  title,
  hint,
  items,
}: {
  testID: string;
  title: string;
  hint: string;
  items: Schemas['ProductCard'][];
}) {
  if (items.length === 0) return null;
  return (
    <View testID={testID} className="gap-2">
      <View>
        <H2>{title}</H2>
        <Muted>{hint}</Muted>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="-mx-4">
        <View className="flex-row gap-3 px-4">
          {items.map((p) => (
            <ProductCard key={p.id} p={p} width="w-44" />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
