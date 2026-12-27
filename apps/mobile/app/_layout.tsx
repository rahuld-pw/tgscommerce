import '../global.css';
import { track } from '../lib/funnel';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ActivityBar } from '../components/activity-bar';
import { colors } from '@gk/ui-tokens';
import { t } from '../lib/i18n';
import { LocationProvider } from '../lib/location';
import { useClassLevels } from '../lib/classes';
import { routeForUrl } from '../lib/logic';
import { notificationUrl, registerPush } from '../lib/push';
import { SessionProvider, useSession } from '../lib/session';

/** Registers push after login and opens the screen a tapped notification points at. */
function PushBridge() {
  const { user } = useSession();
  const router = useRouter();
  const last = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (user) void registerPush().catch(() => undefined);
  }, [user]);

  useEffect(() => {
    const route = last ? routeForUrl(notificationUrl(last.notification)) : null;
    if (route) router.push(route as never);
  }, [last, router]);
  return null;
}

export default function RootLayout() {
  // Class names set by admins show everywhere once loaded (D-186).
  useClassLevels();
  useEffect(() => track('visit'), []);
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <LocationProvider>
          <StatusBar style="dark" />
          <PushBridge />
          <Stack
            screenOptions={{
              headerTintColor: colors.brand[700],
              headerBackButtonDisplayMode: 'minimal',
              headerShadowVisible: false,
              headerStyle: { backgroundColor: colors.canvas },
              headerTitleStyle: { fontWeight: '700', color: colors.ink[900] },
              contentStyle: { backgroundColor: colors.canvas },
            }}
          >
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="(shop)" options={{ headerShown: false }} />
            <Stack.Screen
              name="login"
              options={{ presentation: 'modal', title: t.mobile.login.title }}
            />
            <Stack.Screen
              name="signup"
              options={{ presentation: 'modal', title: t.auth.signupTitle }}
            />
            <Stack.Screen
              name="location"
              options={{ presentation: 'modal', title: t.location.title }}
            />
            <Stack.Screen name="store/[loc]" options={{ headerShown: false }} />
          </Stack>
          <ActivityBar />
        </LocationProvider>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
