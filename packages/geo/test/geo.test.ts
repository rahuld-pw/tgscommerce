import { describe, expect, it, vi } from 'vitest';
import {
  createNominatimProvider,
  haversineKm,
  ipLocationHint,
  isInIndia,
  parseGoogle,
  parseNominatim,
  withGridCache,
} from '../src';

describe('haversineKm', () => {
  it('Bengaluru GPO → Mysuru HO is about 125 km', () => {
    const d = haversineKm({ lat: 12.9763, lng: 77.6033 }, { lat: 12.3106, lng: 76.6525 });
    expect(d).toBeGreaterThan(120);
    expect(d).toBeLessThan(130);
  });
  it('bounds India', () => {
    expect(isInIndia({ lat: 12.97, lng: 77.6 })).toBe(true);
    expect(isInIndia({ lat: 51.5, lng: -0.12 })).toBe(false);
  });
});

describe('parsers', () => {
  it('parses a Nominatim address', () => {
    expect(
      parseNominatim({ address: { postcode: '560 094', city: 'Bengaluru', state: 'Karnataka' } }),
    ).toEqual({
      pincode: '560094',
      city: 'Bengaluru',
      state: 'Karnataka',
      provider: 'nominatim',
    });
    expect(
      parseNominatim({ address: { postcode: 'SW1A 1AA', town: 'London' } })?.pincode,
    ).toBeNull();
    expect(parseNominatim({ error: 'Unable to geocode' })).toBeNull();
  });
  it('parses a Google response', () => {
    const r = parseGoogle({
      status: 'OK',
      results: [
        {
          address_components: [
            { long_name: '570017', types: ['postal_code'] },
            { long_name: 'Mysuru', types: ['locality', 'political'] },
            { long_name: 'Karnataka', types: ['administrative_area_level_1'] },
          ],
        },
      ],
    });
    expect(r).toEqual({
      pincode: '570017',
      city: 'Mysuru',
      state: 'Karnataka',
      provider: 'google',
    });
    expect(parseGoogle({ status: 'ZERO_RESULTS', results: [] })).toBeNull();
  });
});

describe('nominatim provider', () => {
  it('sends an app User-Agent and survives network errors', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ address: { postcode: '560001', city: 'Bengaluru' } })),
      );
    const p = createNominatimProvider({ userAgent: 'GurukulamStore/1.0', fetchImpl });
    expect((await p.reverseGeocode({ lat: 12.97, lng: 77.6 }))?.pincode).toBe('560001');
    expect(fetchImpl.mock.calls[0]![1].headers['User-Agent']).toBe('GurukulamStore/1.0');
    fetchImpl.mockRejectedValueOnce(new Error('offline'));
    expect(await p.reverseGeocode({ lat: 1, lng: 1 })).toBeNull();
  });

  it('grid cache avoids repeat calls for nearby points', async () => {
    const inner = {
      name: 't',
      reverseGeocode: vi
        .fn()
        .mockResolvedValue({ pincode: '560001', city: 'B', state: 'K', provider: 't' }),
    };
    const cached = withGridCache(inner);
    await cached.reverseGeocode({ lat: 12.97631, lng: 77.60331 });
    await cached.reverseGeocode({ lat: 12.97629, lng: 77.60329 });
    expect(inner.reverseGeocode).toHaveBeenCalledTimes(1);
  });
});

describe('ipLocationHint', () => {
  it('reads Vercel headers and decodes city', () => {
    const h: Record<string, string> = {
      'x-vercel-ip-postal-code': '560001',
      'x-vercel-ip-city': 'Bengaluru%20Urban',
    };
    expect(ipLocationHint((k) => h[k])).toEqual({ pincode: '560001', city: 'Bengaluru Urban' });
    expect(ipLocationHint(() => null)).toBeNull();
  });
});
