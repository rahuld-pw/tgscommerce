import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** Light taps for buttons and steppers; ignored where haptics are not available (web). */
export function tap() {
  if (Platform.OS === 'web') return;
  void Haptics.selectionAsync().catch(() => undefined);
}

export function success() {
  if (Platform.OS === 'web') return;
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}
