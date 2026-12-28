export * from './types';
export * from './distance';
export * from './ip-hint';
export { withGridCache } from './cache';
export { createNominatimProvider, parseNominatim, parseNominatimSearch } from './nominatim';
export { createGoogleProvider, parseGoogle, parseGooglePlace } from './google';

import { withGridCache } from './cache';
import { createGoogleProvider } from './google';
import { createNominatimProvider } from './nominatim';
import type { GeoProvider } from './types';

/** Provider that never answers; callers fall back to the nearest pincode in our table. */
export const noopGeoProvider: GeoProvider = { name: 'none', reverseGeocode: async () => null };

export function createGeoProvider(env: {
  GEO_PROVIDER?: string;
  GOOGLE_MAPS_API_KEY?: string;
  NOMINATIM_URL?: string;
  APP_URL?: string;
}): GeoProvider {
  switch (env.GEO_PROVIDER) {
    case 'google':
      if (!env.GOOGLE_MAPS_API_KEY)
        throw new Error('GOOGLE_MAPS_API_KEY is required for GEO_PROVIDER=google');
      return withGridCache(createGoogleProvider({ apiKey: env.GOOGLE_MAPS_API_KEY }));
    case 'nominatim':
      return withGridCache(
        createNominatimProvider({
          baseUrl: env.NOMINATIM_URL,
          userAgent: `PenPencilStore/1.0 (+${env.APP_URL ?? 'https://example.invalid'})`,
        }),
      );
    default:
      return noopGeoProvider;
  }
}
