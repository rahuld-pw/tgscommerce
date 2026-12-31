import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { useReducedMotion, useReducedTransparency } from '../lib/a11y';

/**
 * Soft glows behind every screen (D-208), the app's version of the web's ambient light. Drawn by
 * React Native itself (radial gradients in `backgroundImage`), so no extra native module.
 */
const GLOW = [
  'radial-gradient(ellipse 75% 38% at 10% 6%, rgba(253,186,116,0.5), transparent)',
  'radial-gradient(ellipse 70% 32% at 95% 22%, rgba(165,180,252,0.42), transparent)',
  'radial-gradient(ellipse 80% 36% at 80% 88%, rgba(254,215,170,0.5), transparent)',
  'radial-gradient(ellipse 65% 30% at 5% 70%, rgba(186,230,253,0.4), transparent)',
].join(', ');

/**
 * A fixed layer behind the screen content. It is drawn once and drifts with a
 * native-driver transform, so it costs no re-renders. Still for reduced motion, gone for
 * reduced transparency.
 */
export function Ambient() {
  const still = useReducedMotion();
  const plain = useReducedTransparency();
  const drift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1,
          duration: 24000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(drift, {
          toValue: 0,
          duration: 24000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drift, still]);
  if (plain) return null;
  const move = {
    transform: [
      { translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-14, 14] }) },
      { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [-10, 10] }) },
      { scale: drift.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1.14] }) },
    ],
  };
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { backgroundImage: GLOW }, move]}
    />
  );
}
