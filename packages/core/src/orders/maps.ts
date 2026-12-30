/**
 * Directions link for a delivery address (D-203): straight to the customer's map pin when they
 * saved one, else a search for the address text. Google Maps URLs open the Maps app on phones.
 */
export function navigationUrl(
  a: { lat?: number | null; lng?: number | null } | null,
  text: string,
): string | null {
  if (a && typeof a.lat === 'number' && typeof a.lng === 'number')
    return `https://www.google.com/maps/dir/?api=1&destination=${a.lat.toFixed(6)},${a.lng.toFixed(6)}`;
  return text
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}`
    : null;
}

/** A small map view of a pin, for the customer to check it (no directions). */
export function pinViewUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}
