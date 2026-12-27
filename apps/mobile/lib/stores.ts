import type { Schemas } from './api';

type Store = Schemas['PublicStore'];

/** Directions link for a store (opens the maps app or browser). */
export const directionsUrl = (s: Store) =>
  s.lat !== null && s.lng !== null
    ? `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
    : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
        `${s.name}, ${s.addressLine}, ${s.city} ${s.pincode}`,
      )}`;
