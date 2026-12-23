import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBusy } from '../lib/activity';
import { t } from '../lib/i18n';

/** A thin moving bar at the top while the app talks to the server (after 200 ms). */
export function ActivityBar() {
  const shown = useBusy();
  const insets = useSafeAreaInsets();
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!shown) return;
    x.setValue(0);
    const loop = Animated.loop(
      Animated.timing(x, {
        toValue: 1,
        duration: 1100,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [shown, x]);
  if (!shown) return null;
  return (
    <View
      pointerEvents="none"
      accessibilityRole="progressbar"
      accessibilityLabel={t.mobile.working}
      testID="activity-bar"
      style={{
        position: 'absolute',
        top: insets.top,
        left: 0,
        right: 0,
        height: 3,
        overflow: 'hidden',
      }}
    >
      <Animated.View
        className="h-full w-1/3 rounded-full bg-brand-500"
        style={{
          transform: [
            { translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-160, 480] }) },
          ],
        }}
      />
    </View>
  );
}
