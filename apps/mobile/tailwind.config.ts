import type { Config } from 'tailwindcss';
import { nativewindTheme } from '@gk/ui-tokens';

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nativewind ships CJS only
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: nativewindTheme.colors,
      borderRadius: nativewindTheme.borderRadius,
    },
  },
} satisfies Config;
