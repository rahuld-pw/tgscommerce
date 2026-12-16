import { Stack, useLocalSearchParams } from 'expo-router';
import { ProductList } from '../../components/product-list';
import { t } from '../../lib/i18n';

export default function Category() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <>
      <Stack.Screen options={{ title: t.mobile.tabs.categories }} />
      <ProductList category={slug} />
    </>
  );
}
