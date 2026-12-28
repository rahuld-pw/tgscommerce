import type { GeoProvider, GeocodeResult, LatLng } from './types';

/**
 * Wrap a provider with an in-process cache keyed on a ~110 m grid (3 decimals). Keeps us well
 * inside Nominatim's 1 request/second usage policy and makes repeat lookups free.
 */
export function withGridCache(provider: GeoProvider, maxEntries = 5000): GeoProvider {
  const cache = new Map<string, GeocodeResult | null>();
  return {
    name: provider.name,
    ...(provider.locatePincode ? { locatePincode: provider.locatePincode.bind(provider) } : {}),
    async reverseGeocode(point: LatLng) {
      const key = `${point.lat.toFixed(3)},${point.lng.toFixed(3)}`;
      if (cache.has(key)) {
        const v = cache.get(key)!;
        cache.delete(key);
        cache.set(key, v);
        return v;
      }
      const result = await provider.reverseGeocode(point);
      cache.set(key, result);
      if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
      return result;
    },
  };
}
