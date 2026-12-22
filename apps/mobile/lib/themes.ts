import { colors } from '@gk/ui-tokens';

/** Gradient stops for the marketing themes (D-108); the web uses the same names as CSS gradients. */
export type Theme = 'brand' | 'accent' | 'sky' | 'emerald' | 'rose' | 'ink';

export const GRADIENTS: Record<Theme, readonly [string, string, string]> = {
  brand: [colors.brand[400], colors.brand[500], colors.brand[700]],
  accent: [colors.accent[500], colors.accent[600], colors.accent[900]],
  sky: ['#38bdf8', '#0284c7', '#0c4a6e'],
  emerald: ['#34d399', '#059669', '#064e3b'],
  rose: ['#fb7185', '#e11d48', '#881337'],
  ink: ['#57534e', '#292524', colors.ink[900]],
};

/** Soft tile colours for category and school shortcuts, picked by position. */
export const TILE_TONES = [
  { bg: '#fff1e6', fg: colors.brand[700] },
  { bg: colors.accent[50], fg: colors.accent[700] },
  { bg: '#e0f2fe', fg: '#0369a1' },
  { bg: '#dcfce7', fg: '#15803d' },
  { bg: '#ffe4e6', fg: '#be123c' },
  { bg: '#fef9c3', fg: '#a16207' },
] as const;
