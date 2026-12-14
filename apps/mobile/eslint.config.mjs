import base from '@gk/config/eslint';

export default [
  ...base,
  { ignores: ['.expo/**', 'expo-env.d.ts', 'babel.config.js', 'metro.config.js'] },
];
