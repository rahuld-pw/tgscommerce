/**
 * Design tokens. Web consumes them as CSS variables (see apps/web/app/globals.css, generated
 * by `cssVariables()`); mobile consumes `nativewindTheme` in its tailwind config.
 */
export const colors = {
  brand: {
    50: '#fff7ed',
    100: '#ffedd5',
    200: '#fed7aa',
    300: '#fdba74',
    400: '#fb923c',
    500: '#ea7a12',
    600: '#b45309',
    700: '#9f4b09',
    800: '#7c3a0a',
    900: '#4a2306',
  },
  /** Deep indigo accent for contrast with the saffron brand (hero, footer, highlights). */
  accent: {
    50: '#eef2ff',
    100: '#e0e7ff',
    500: '#6366f1',
    600: '#4f46e5',
    700: '#4338ca',
    900: '#1e1b4b',
  },
  ink: { 900: '#1c1917', 700: '#44403c', 500: '#6f6863', 300: '#d6d3d1', 100: '#f5f5f4' },
  surface: '#ffffff',
  canvas: '#fbfaf8',
  success: '#15803d',
  warning: '#b45309',
  danger: '#b91c1c',
  info: '#1d4ed8',
} as const;

export const radii = { sm: '8px', md: '12px', lg: '18px', xl: '24px', full: '9999px' } as const;
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '2xl': 32 } as const;
export const fontFamily = {
  sans: ['"Noto Sans"', 'system-ui', 'sans-serif'],
  display: ['"Plus Jakarta Sans"', '"Noto Sans"', 'system-ui', 'sans-serif'],
} as const;

/** Flatten tokens into `--gk-*` CSS custom properties. */
export function cssVariables(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(colors)) {
    if (typeof value === 'string') out[`--gk-${name}`] = value;
    else for (const [shade, hex] of Object.entries(value)) out[`--gk-${name}-${shade}`] = hex;
  }
  for (const [k, v] of Object.entries(radii)) out[`--gk-radius-${k}`] = v;
  return out;
}

export const nativewindTheme = {
  colors,
  borderRadius: radii,
  fontFamily,
} as const;
