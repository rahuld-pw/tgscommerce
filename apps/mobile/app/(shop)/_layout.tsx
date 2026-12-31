import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@gk/ui-tokens';
import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import { type ColorValue, Platform, StyleSheet, View } from 'react-native';
import { BrandTitle } from '../../components/brand-title';
import { TabBarSpace } from '../../components/ui';
import { useReducedTransparency } from '../../lib/a11y';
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

const TAB_BAR_HEIGHT = 64;

/**
 * Glass behind the tab bar (D-208): real blur on iOS; Android gets frosted white, since its
 * blur needs the screen wrapped in a blur target the navigator does not offer.
 */
function TabBarGlass() {
  const plain = useReducedTransparency();
  if (Platform.OS === 'ios' && !plain)
    return (
      <BlurView tint="systemChromeMaterialLight" intensity={80} style={StyleSheet.absoluteFill} />
    );
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: plain ? '#ffffff' : 'rgba(255,255,255,0.9)' },
      ]}
    />
  );
}

export default function ShopTabs() {
  const count = useCartCount();
  return (
    <TabBarSpace.Provider value={TAB_BAR_HEIGHT}>
      <Tabs
        screenListeners={{ tabPress: () => tap() }}
        screenOptions={{
          tabBarActiveTintColor: colors.brand[600],
          tabBarInactiveTintColor: colors.ink[500],
          tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
          tabBarStyle: {
            position: 'absolute',
            backgroundColor: 'transparent',
            borderTopColor: 'rgba(255,255,255,0.7)',
            height: TAB_BAR_HEIGHT,
            paddingTop: 6,
            elevation: 0,
          },
          tabBarBackground: () => <TabBarGlass />,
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
    </TabBarSpace.Provider>
  );
}
