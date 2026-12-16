// Monorepo-aware Metro config (Expo's default handles pnpm workspaces since SDK 52) + NativeWind.
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

module.exports = withNativeWind(getDefaultConfig(__dirname), {
  input: './global.css',
  configPath: './tailwind.config.ts',
});
