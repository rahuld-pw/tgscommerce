import { Tabs } from 'expo-router';
import { Text, type ColorValue } from 'react-native';
import { colors } from '@gk/ui-tokens';
import { StaffMenu } from '../../../components/staff-menu';
import { t } from '../../../lib/i18n';

const icon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;
  };

export default function StoreTabs() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand[600],
        headerRight: () => <StaffMenu />,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t.mobile.store.queue, tabBarIcon: icon('📋') }} />
      <Tabs.Screen
        name="pickup"
        options={{ title: t.mobile.store.pickup, tabBarIcon: icon('🔑') }}
      />
      <Tabs.Screen name="stock" options={{ title: t.mobile.store.stock, tabBarIcon: icon('📦') }} />
      <Tabs.Screen
        name="counts"
        options={{ title: t.mobile.store.counts, tabBarIcon: icon('🔢') }}
      />
    </Tabs>
  );
}
