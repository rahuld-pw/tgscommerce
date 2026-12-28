import { logger } from '@gk/logger';
import type { GeoProvider, GeocodeResult, LatLng, PincodePlace } from './types';

interface GoogleComponent {
  long_name: string;
  types: string[];
}
interface GoogleResponse {
  status: string;
  results: {
    address_components: GoogleComponent[];
    geometry?: { location?: { lat: number; lng: number } };
  }[];
}

/** Forward lookup result → place. */
export function parseGooglePlace(body: GoogleResponse): PincodePlace | null {
  const loc = body.status === 'OK' ? body.results[0]?.geometry?.location : undefined;
  if (!loc) return null;
  const g = parseGoogle(body);
  return { lat: loc.lat, lng: loc.lng, city: g?.city ?? null, state: g?.state ?? null };
}

export function parseGoogle(body: GoogleResponse): GeocodeResult | null {
  if (body.status !== 'OK' || body.results.length === 0) return null;
  const find = (type: string) => {
    for (const r of body.results) {
      const c = r.address_components.find((x) => x.types.includes(type));
      if (c) return c.long_name;
    }
    return null;
  };
  const pin = find('postal_code');
  return {
    pincode: pin && /^[1-9]\d{5}$/.test(pin) ? pin : null,
    city:
      find('locality') ??
      find('administrative_area_level_3') ??
      find('administrative_area_level_2'),
    state: find('administrative_area_level_1'),
    provider: 'google',
  };
}

export function createGoogleProvider(opts: {
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): GeoProvider {
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    name: 'google',
    async reverseGeocode(p: LatLng) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${p.lat},${p.lng}&key=${encodeURIComponent(opts.apiKey)}`;
      try {
        const res = await doFetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 4000) });
        if (!res.ok) return null;
        return parseGoogle((await res.json()) as GoogleResponse);
      } catch (err) {
        logger.warn({ err }, 'google reverse geocode failed');
        return null;
      }
    },
    async locatePincode(pincode: string) {
      if (!/^[1-9]\d{5}$/.test(pincode)) return null;
      const url = `https://maps.googleapis.com/maps/api/geocode/json?components=postal_code:${pincode}|country:IN&key=${encodeURIComponent(opts.apiKey)}`;
      try {
        const res = await doFetch(url, { signal: AbortSignal.timeout(opts.timeoutMs ?? 4000) });
        if (!res.ok) return null;
        return parseGooglePlace((await res.json()) as GoogleResponse);
      } catch (err) {
        logger.warn({ err }, 'google pincode lookup failed');
        return null;
      }
    },
  };
}
