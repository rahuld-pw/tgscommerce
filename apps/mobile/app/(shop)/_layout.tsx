import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@gk/ui-tokens';
import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { BrandTitle } from '../../components/brand-title';
import { useCartCount } from '../../lib/cart-quantities';
import { tap } from '../../lib/haptics';
import { t } from '../../lib/i18n';

type Name = React.ComponentProps<typeof Ionicons>['name'];

/** Outline icon normally, filled when the tab is active. */
const icon = (name: string) =>
  function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return (
      <Ionicons
        name={(focused ? name : `${name}-outline`) as Name}
        size={24}
        color={color as string}
      />
    );
  };

export default function ShopTabs() {
  const count = useCartCount();
  return (
    <Tabs
      screenListeners={{ tabPress: () => tap() }}
      screenOptions={{
        tabBarActiveTintColor: colors.brand[600],
        tabBarInactiveTintColor: colors.ink[500],
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
        tabBarStyle: { borderTopColor: colors.ink[100], height: 64, paddingTop: 6 },
        headerTintColor: colors.ink[900],
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.canvas },
        headerTitleStyle: { fontWeight: '800' },
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t.app.name,
          headerTitle: () => <BrandTitle />,
          tabBarLabel: t.mobile.tabs.shop,
          tabBarIcon: icon('home'),
        }}
      />
      <Tabs.Screen
        name="categories"
        options={{ title: t.mobile.tabs.categories, tabBarIcon: icon('grid') }}
      />
      <Tabs.Screen
        name="cart"
        options={{
          title: t.cart.title,
          tabBarLabel: t.mobile.tabs.cart,
          tabBarIcon: icon('bag-handle'),
          tabBarBadge: count > 0 ? (count > 99 ? '99+' : count) : undefined,
          tabBarBadgeStyle: { backgroundColor: colors.brand[600], fontSize: 11 },
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: t.orders.title,
          tabBarLabel: t.mobile.tabs.orders,
          tabBarIcon: icon('receipt'),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{ title: t.mobile.account.title, tabBarIcon: icon('person-circle') }}
      />
    </Tabs>
  );
}
