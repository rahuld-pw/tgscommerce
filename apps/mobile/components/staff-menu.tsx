import { router } from 'expo-router';
import { ActionSheetIOS, Alert, Platform, Pressable, Text } from 'react-native';
import { format, t } from '../lib/i18n';
import { useSession } from '../lib/session';

/** Header button for store/agent mode: switch mode or sign out. */
export function StaffMenu() {
  const { modes, mode, setMode, signOut } = useSession();
  const others = modes.filter((m) => m !== mode);
  const items = [
    ...others.map((m) => ({
      label: format(t.mobile.modes.switchTo, { mode: t.mobile.modes[m] }),
      run: () => {
        setMode(m);
        router.replace('/');
      },
    })),
    {
      label: t.nav.logout,
      run: () =>
        void signOut().then(() => {
          router.replace('/');
        }),
    },
  ];
  const open = () => {
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: [...items.map((i) => i.label), t.mobile.common.cancel],
          cancelButtonIndex: items.length,
        },
        (i) => items[i]?.run(),
      );
    else
      Alert.alert(t.mobile.modes.title, undefined, [
        ...items.map((i) => ({ text: i.label, onPress: i.run })),
        { text: t.mobile.common.cancel, style: 'cancel' as const },
      ]);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.mobile.modes.title}
      onPress={open}
      className="px-2"
    >
      <Text className="text-2xl text-brand-700">⋯</Text>
    </Pressable>
  );
}
