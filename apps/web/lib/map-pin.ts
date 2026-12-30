/**
 * Map pin fields on address forms (D-203). `AddressPinField` always sends `lat` and `lng`
 * (filled with the saved pin when editing), so: both numbers = save that pin, both blank =
 * no pin (clears a saved one), fields absent = leave the pin as it is.
 */
export function pinFromForm(fd: FormData): { lat?: number | null; lng?: number | null } {
  if (!fd.has('lat') || !fd.has('lng')) return {};
  const lat = Number(String(fd.get('lat') ?? '').trim() || NaN);
  const lng = Number(String(fd.get('lng') ?? '').trim() || NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { lat: null, lng: null };
  return { lat, lng };
}
