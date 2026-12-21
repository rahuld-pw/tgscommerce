import type { ExpoConfig } from 'expo/config';

/**
 * EAS build profiles (eas.json) set EXPO_PUBLIC_API_BASE_URL and APP_VARIANT. EAS_PROJECT_ID
 * comes from `eas init` (needed for push tokens and OTA updates); without it the app still
 * runs, push registration is skipped and updates are off.
 */
const variant = process.env.APP_VARIANT ?? 'development';
const projectId = process.env.EAS_PROJECT_ID;
const suffix = variant === 'production' ? '' : `.${variant}`;

const config: ExpoConfig = {
  name: variant === 'production' ? 'Gurukulam Store' : `Gurukulam (${variant})`,
  slug: 'gurukulam-store',
  scheme: 'gurukulam',
  version: '0.8.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier: `in.gurukulam.store${suffix}`,
    supportsTablet: false,
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: {
    package: `in.gurukulam.store${suffix}`,
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#1e1b4b' },
    permissions: ['CAMERA', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'],
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-web-browser',
    [
      'expo-camera',
      {
        cameraPermission:
          'Gurukulam uses the camera to scan pickup QR codes and to take delivery proof photos.',
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-image-picker',
      {
        cameraPermission: 'Gurukulam uses the camera to take delivery proof photos.',
        photosPermission: false,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission:
          'Gurukulam uses your location to show what can be delivered to you and, for delivery staff, to record where a parcel was handed over.',
      },
    ],
    [
      'expo-notifications',
      { defaultChannel: 'orders', icon: './assets/notification-icon.png', color: '#1e1b4b' },
    ],
  ],
  experiments: { typedRoutes: true },
  runtimeVersion: { policy: 'appVersion' },
  updates: projectId
    ? {
        url: `https://u.expo.dev/${projectId}`,
        checkAutomatically: 'ON_LOAD',
        fallbackToCacheTimeout: 0,
      }
    : { enabled: false },
  extra: {
    variant,
    ...(projectId ? { eas: { projectId } } : {}),
  },
};

export default config;
