export interface LatLng {
  lat: number;
  lng: number;
}

export interface GeocodeResult {
  pincode: string | null;
  city: string | null;
  state: string | null;
  provider: string;
}

export interface GeoProvider {
  readonly name: string;
  /** Returns null when the provider has no answer; throws only on programming errors. */
  reverseGeocode(point: LatLng): Promise<GeocodeResult | null>;
}
