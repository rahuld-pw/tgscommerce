import { Stack, useLocalSearchParams } from 'expo-router';
import { ProductList } from '../components/product-list';
import { format, t } from '../lib/i18n';

export default function Search() {
  const { q } = useLocalSearchParams<{ q?: string }>();
  return (
    <>
      <Stack.Screen
        options={{ title: q ? format(t.catalog.resultsFor, { q }) : t.catalog.search }}
      />
      <ProductList q={q} />
    </>
  );
}
