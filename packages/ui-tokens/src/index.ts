/**
 * Design tokens. Web consumes them as CSS variables (see apps/web/app/globals.css, generated
 * by `cssVariables()`); mobile consumes `nativewindTheme` in its tailwind config.
 */
export const colors = {
  brand: { 50: '#fff7ed', 100: '#ffedd5', 500: '#ea7a12', 600: '#b45309', 700: '#9f4b09' },
  ink: { 900: '#1c1917', 700: '#44403c', 500: '#6f6863', 300: '#d6d3d1', 100: '#f5f5f4' },
  surface: '#ffffff',
  success: '#15803d',
  warning: '#b45309',
  danger: '#b91c1c',
  info: '#1d4ed8',
} as const;

export const radii = { sm: '6px', md: '10px', lg: '16px', full: '9999px' } as const;
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '2xl': 32 } as const;
export const fontFamily = { sans: ['"Noto Sans"', 'system-ui', 'sans-serif'] } as const;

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
