/**
 * Map tiles for live tracking (D-205): OpenFreeMap (free, no key, OpenStreetMap data). Set
 * NEXT_PUBLIC_MAP_STYLE_URL to use another MapLibre style, e.g. a self-hosted one; its origin
 * is added to the Content Security Policy at build time.
 */
export const MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/liberty';
