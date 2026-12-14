// Monorepo-aware Metro config (Expo's default handles pnpm workspaces since SDK 52).
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
