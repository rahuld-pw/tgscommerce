import { BrandTitle } from '../../components/brand-title';
import { Tabs } from 'expo-router';
import { Text, type ColorValue } from 'react-native';
import { colors } from '@gk/ui-tokens';
import { t } from '../../lib/i18n';

const icon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;
  };

export default function ShopTabs() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand[600],
        headerTintColor: colors.ink[900],
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t.app.name,
          headerTitle: () => <BrandTitle />,
          tabBarLabel: t.mobile.tabs.shop,
          tabBarIcon: icon('🏠'),
        }}
      />
      <Tabs.Screen
        name="categories"
        options={{ title: t.mobile.tabs.categories, tabBarIcon: icon('▦') }}
      />
      <Tabs.Screen
        name="cart"
        options={{ title: t.cart.title, tabBarLabel: t.mobile.tabs.cart, tabBarIcon: icon('🛒') }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: t.orders.title,
          tabBarLabel: t.mobile.tabs.orders,
          tabBarIcon: icon('📦'),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: t.mobile.account.title, tabBarIcon: icon('👤') }}
      />
    </Tabs>
  );
}
