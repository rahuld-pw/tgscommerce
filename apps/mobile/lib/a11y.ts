import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

type Setting = 'reduceMotionChanged' | 'reduceTransparencyChanged';

function useSetting(event: Setting, read: () => Promise<boolean>): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    read()
      .then((v) => live && setOn(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener(event, (v: boolean) => setOn(v));
    return () => {
      live = false;
      sub.remove();
    };
  }, [event, read]);
  return on;
}

/** The phone's "reduce motion" setting. */
export const useReducedMotion = () =>
  useSetting('reduceMotionChanged', AccessibilityInfo.isReduceMotionEnabled);

/** iOS "reduce transparency" (always false on Android). */
export const useReducedTransparency = () =>
  useSetting('reduceTransparencyChanged', AccessibilityInfo.isReduceTransparencyEnabled);
