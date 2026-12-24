import { PickupBanner } from './location-chip';
import { useState } from 'react';
import { View } from 'react-native';
import { api, call, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { activeGrades, gradeLabel } from '../lib/logic';
import { useClassLevels } from '../lib/classes';
import { useLocation } from '../lib/location';
import { useLoad } from '../lib/use-load';
import { ProductCard } from './product-card';
import { Button, Chips, Empty, ErrorBox, Loading, Muted, Screen } from './ui';
import { Text } from 'react-native';

type TermKind = Schemas['CatalogFilters']['facets'][number]['kind'];

type Sort = 'relevance' | 'price_asc' | 'price_desc' | 'name' | 'newest' | 'rating';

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
  useClassLevels();
  const { pincode, mode } = useLocation();
  const pickup = !!pincode && mode === 'pickup';
  const [sort, setSort] = useState<Sort>(q ? 'relevance' : 'name');
  const [items, setItems] = useState<Schemas['ProductCard'][]>([]);
  const [page, setPage] = useState(1);
  // Board / stream / subject / medium / publisher / section filters (D-123).
  const [showFilters, setShowFilters] = useState(false);
  const [terms, setTerms] = useState<Partial<Record<TermKind, string>>>({});
  const facets = useLoad(async () => (await call(api.GET('/catalog/filters'))).facets, []);
  // School and class filters (not on a school's own page, which already picks both).
  const [pickSchool, setPickSchool] = useState('');
  const [grade, setGrade] = useState('');
  const schools = useLoad(
    async () => (school ? [] : (await call(api.GET('/schools'))).schools),
    [school],
  );
  const activeTerms =
    Object.values(terms).filter(Boolean).length + (pickSchool ? 1 : 0) + (grade ? 1 : 0);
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
            ...(school || pickSchool ? { school: school ?? pickSchool } : {}),
            ...(grade ? { grade: Number(grade) } : {}),
            ...(pincode ? { pincode } : {}),
            ...(pickup ? { mode: 'pickup' as const } : {}),
            ...terms,
          },
        },
      }),
    );
    setItems((prev) => (page === 1 ? res.items : [...prev, ...res.items]));
    return res;
  }, [q, category, school, pickSchool, grade, pincode, pickup, sort, page, JSON.stringify(terms)]);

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
          { value: 'rating', label: t.catalog.sortRating },
        ]}
        value={sort}
        onChange={(v) => {
          setSort(v);
          setPage(1);
        }}
      />
      {facets.data?.length || schools.data?.length ? (
        <Button
          title={
            activeTerms
              ? `${t.catalog.filters} · ${format(t.catalog.activeCount, { n: activeTerms })}`
              : t.catalog.filters
          }
          variant="secondary"
          onPress={() => setShowFilters(!showFilters)}
        />
      ) : null}
      {showFilters && schools.data?.length ? (
        <View className="gap-1.5">
          <Text className="text-xs font-semibold uppercase text-ink-500">{t.catalog.school}</Text>
          <Chips
            options={[
              { value: '', label: t.catalog.anySchool },
              ...schools.data.map((x) => ({ value: x.slug, label: x.name })),
            ]}
            value={pickSchool}
            onChange={(v) => {
              setPickSchool(v);
              setPage(1);
            }}
          />
        </View>
      ) : null}
      {showFilters && !school ? (
        <View className="gap-1.5">
          <Text className="text-xs font-semibold uppercase text-ink-500">{t.catalog.grade}</Text>
          <Chips
            options={[
              { value: '', label: t.catalog.anyGrade },
              ...activeGrades().map((g) => ({
                value: String(g),
                label: gradeLabel(g),
              })),
            ]}
            value={grade}
            onChange={(v) => {
              setGrade(v);
              setPage(1);
            }}
          />
        </View>
      ) : null}
      {showFilters
        ? facets.data?.map((f) => (
            <View key={f.kind} className="gap-1.5">
              <Text className="text-xs font-semibold uppercase text-ink-500">
                {t.catalog.termKinds[f.kind]}
              </Text>
              <Chips
                options={[
                  { value: '', label: t.catalog.anyTerm },
                  ...f.terms.map((x) => ({ value: x.slug, label: x.name })),
                ]}
                value={terms[f.kind] ?? ''}
                onChange={(v) => {
                  setTerms({ ...terms, [f.kind]: v || undefined });
                  setPage(1);
                }}
              />
            </View>
          ))
        : null}
      {r.data ? <Muted>{format(t.catalog.results, { n: r.data.total })}</Muted> : null}
      {r.data?.searchNote?.corrected ? (
        <Muted>{format(t.searchWords.showingFor, { q: r.data.searchNote.corrected })}</Muted>
      ) : null}
      {r.data?.searchNote?.loose ? <Muted>{t.searchWords.loose}</Muted> : null}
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
