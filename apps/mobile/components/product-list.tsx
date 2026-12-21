import { PickupBanner } from './location-chip';
import { useState } from 'react';
import { View } from 'react-native';
import { api, call, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { useLocation } from '../lib/location';
import { useLoad } from '../lib/use-load';
import { ProductCard } from './product-card';
import { Button, Chips, Empty, ErrorBox, Loading, Muted, Screen } from './ui';

type Sort = 'relevance' | 'price_asc' | 'price_desc' | 'name' | 'newest';

/** Paged product grid for search, a category or a school's booklist. */
export function ProductList({
  q,
  category,
  school,
  header,
}: {
  q?: string;
  category?: string;
  school?: string;
  header?: React.ReactNode;
}) {
  const { pincode, mode } = useLocation();
  const pickup = !!pincode && mode === 'pickup';
  const [sort, setSort] = useState<Sort>(q ? 'relevance' : 'name');
  const [items, setItems] = useState<Schemas['ProductCard'][]>([]);
  const [page, setPage] = useState(1);
  const r = useLoad(async () => {
    const res = await call(
      api.GET('/products', {
        params: {
          query: {
            page,
            pageSize: 24,
            sort,
            ...(q ? { q } : {}),
            ...(category ? { category } : {}),
            ...(school ? { school } : {}),
            ...(pincode ? { pincode } : {}),
            ...(pickup ? { mode: 'pickup' as const } : {}),
          },
        },
      }),
    );
    setItems((prev) => (page === 1 ? res.items : [...prev, ...res.items]));
    return res;
  }, [q, category, school, pincode, pickup, sort, page]);

  return (
    <Screen refreshing={r.refreshing} onRefresh={() => (page === 1 ? r.refresh() : setPage(1))}>
      {header}
      <PickupBanner />
      <Chips
        options={[
          ...(q ? [{ value: 'relevance' as Sort, label: t.catalog.sortRelevance }] : []),
          { value: 'name', label: t.catalog.sortName },
          { value: 'price_asc', label: t.catalog.sortPriceAsc },
          { value: 'price_desc', label: t.catalog.sortPriceDesc },
          { value: 'newest', label: t.catalog.sortNewest },
        ]}
        value={sort}
        onChange={(v) => {
          setSort(v);
          setPage(1);
        }}
      />
      {r.data ? <Muted>{format(t.catalog.results, { n: r.data.total })}</Muted> : null}
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      <View className="flex-row flex-wrap justify-between gap-y-3">
        {items.map((p) => (
          <ProductCard key={p.id} p={p} />
        ))}
      </View>
      {r.loading ? <Loading /> : null}
      {r.data && !r.loading && items.length === 0 ? (
        <Empty
          message={
            r.data.locationFiltered && pincode
              ? format(t.catalog.noResultsHere, { pincode })
              : t.catalog.noResults
          }
        />
      ) : null}
      {r.data && items.length < r.data.total && !r.loading ? (
        <Button title={t.catalog.next} variant="secondary" onPress={() => setPage(page + 1)} />
      ) : null}
    </Screen>
  );
}
