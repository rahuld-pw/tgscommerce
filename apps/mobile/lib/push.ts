import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api, call } from './api';
import { kv } from './store';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/**
 * Ask for notification permission and register this device's Expo push token for the user
 * (D-086). Silently does nothing on simulators, without an EAS project id, or when denied.
 */
export async function registerPush(): Promise<'registered' | 'denied' | 'unsupported'> {
  if (!Device.isDevice) return 'unsupported';
  const projectId =
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    Constants.easConfig?.projectId;
  if (!projectId) return 'unsupported';
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('orders', {
      name: 'Orders',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await call(
    api.POST('/devices', {
      body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
    }),
  );
  await kv.set('push_token', token);
  return 'registered';
}

export async function unregisterPush() {
  const token = await kv.get('push_token');
  if (!token) return;
  await call(api.DELETE('/devices', { body: { token } })).catch(() => undefined);
  await kv.del('push_token');
}

/** The `data.url` of a tapped notification (e.g. gurukulam://orders/GK-…). */
export function notificationUrl(n: Notifications.Notification): string | null {
  const url = (n.request.content.data as { url?: unknown } | undefined)?.url;
  return typeof url === 'string' ? url : null;
}
