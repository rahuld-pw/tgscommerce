/**
 * Best-effort location hint from CDN/proxy headers. Used ONLY to prefill the pincode modal,
 * never as the delivery location (SPEC §4).
 */
export interface IpHint {
  pincode: string | null;
  city: string | null;
}

export function ipLocationHint(get: (name: string) => string | null | undefined): IpHint | null {
  const pin = get('x-vercel-ip-postal-code') ?? get('cf-postal-code') ?? get('x-geo-postal-code');
  const rawCity = get('x-vercel-ip-city') ?? get('cf-ipcity') ?? get('x-geo-city');
  let city: string | null = null;
  if (rawCity) {
    try {
      city = decodeURIComponent(rawCity);
    } catch {
      city = rawCity;
    }
  }
  const pincode = pin && /^[1-9]\d{5}$/.test(pin) ? pin : null;
  return pincode || city ? { pincode, city } : null;
}
