import { logger } from '@gk/logger';
import type { GeoProvider, GeocodeResult, LatLng } from './types';

export interface NominatimOptions {
  baseUrl?: string;
  /** Nominatim requires an identifying User-Agent for the application (not a person). */
  userAgent: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface NominatimResponse {
  address?: {
    postcode?: string;
    city?: string;
    town?: string;
    village?: string;
    suburb?: string;
    county?: string;
    state_district?: string;
    state?: string;
  };
  error?: string;
}

export function parseNominatim(body: NominatimResponse): GeocodeResult | null {
  if (!body.address || body.error) return null;
  const a = body.address;
  const pin = a.postcode?.replace(/\s/g, '');
  return {
    pincode: pin && /^[1-9]\d{5}$/.test(pin) ? pin : null,
    city: a.city ?? a.town ?? a.state_district ?? a.county ?? a.village ?? null,
    state: a.state ?? null,
    provider: 'nominatim',
  };
}

/** OpenStreetMap Nominatim reverse geocoder. Wrap with withGridCache (usage policy: ≤1 req/s). */
export function createNominatimProvider(opts: NominatimOptions): GeoProvider {
  const base = opts.baseUrl ?? 'https://nominatim.openstreetmap.org';
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    name: 'nominatim',
    async reverseGeocode(p: LatLng) {
      const url = `${base}/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${p.lat}&lon=${p.lng}`;
      try {
        const res = await doFetch(url, {
          headers: { 'User-Agent': opts.userAgent, 'Accept-Language': 'en' },
          signal: AbortSignal.timeout(opts.timeoutMs ?? 4000),
        });
        if (!res.ok) return null;
        return parseNominatim((await res.json()) as NominatimResponse);
      } catch (err) {
        logger.warn({ err }, 'nominatim reverse geocode failed');
        return null;
      }
    },
  };
}
