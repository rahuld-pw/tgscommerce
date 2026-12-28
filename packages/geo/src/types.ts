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

/** Where a pincode is: its centre point, city and state. */
export interface PincodePlace extends LatLng {
  city: string | null;
  state: string | null;
}

export interface GeoProvider {
  readonly name: string;
  /** Returns null when the provider has no answer; throws only on programming errors. */
  reverseGeocode(point: LatLng): Promise<GeocodeResult | null>;
  /** Pincode → place (forward lookup), when the provider offers it. Null when unknown. */
  locatePincode?(pincode: string): Promise<PincodePlace | null>;
}
