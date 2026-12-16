/** Our normalised courier states (PLAN §D.3). `null` from a map means "record only". */
export type CourierStatus =
  | 'picked_up_by_courier'
  | 'in_transit'
  | 'out_for_delivery'
  | 'delivered'
  | 'ndr'
  | 'rto_initiated'
  | 'rto_delivered'
  | 'cancelled';

export type ProviderName = 'shiprocket' | 'delhivery' | 'manual' | 'fake';

export interface Party {
  name: string;
  phone: string;
  email?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  pincode: string;
}

export interface ParcelItem {
  name: string;
  sku: string;
  units: number;
  /** GST-inclusive selling price per unit, paise. */
  unitPricePaise: number;
  hsn?: string | null;
}

export interface CreateShipmentInput {
  /** Our shipment number: the provider's order reference, so a retry finds the same booking. */
  reference: string;
  orderDate: Date;
  /** The provider-side pickup address name (locations.courier_pickup_ref). */
  pickupRef: string | null;
  from: Party;
  to: Party;
  items: ParcelItem[];
  paymentMode: 'prepaid' | 'cod';
  /** Cash to collect for COD; 0 for prepaid. */
  codAmountPaise: number;
  totalPaise: number;
  weightG: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
  /** Provider courier id chosen from the rates (Shiprocket); empty = provider's recommendation. */
  courierId?: string | null;
  /** Manual provider only: what staff typed. */
  manual?: { awb: string; courierName: string; trackingUrl?: string | null };
}

export interface Booking {
  provider: ProviderName;
  /** Provider order id (Shiprocket), needed to cancel. */
  providerOrderId: string | null;
  providerShipmentId: string | null;
  awb: string;
  courierName: string | null;
  trackingUrl: string | null;
}

export interface CourierRate {
  courierId: string;
  courierName: string;
  ratePaise: number;
  etaDays: number | null;
  cod: boolean;
}

export interface ServiceabilityInput {
  fromPincode: string;
  toPincode: string;
  weightG: number;
  cod: boolean;
}

export interface TrackingEvent {
  providerStatus: string;
  mapped: CourierStatus | null;
  at: Date;
  location: string | null;
  note: string | null;
  /** Unique per scan, so the same scan from webhook and poll is stored once. */
  dedupeKey: string;
}

export interface TrackingUpdate {
  /** Idempotency key for webhook_events (source = provider name). */
  eventId: string;
  awb: string;
  events: TrackingEvent[];
}

export type NdrAction = 'reattempt' | 'rto';

export interface ShippingProvider {
  readonly name: ProviderName;
  /** Shown to staff ("Shiprocket", "Delhivery", "Manual entry", "Test courier"). */
  readonly label: string;
  /** False for the manual provider: staff type the AWB instead of booking. */
  readonly books: boolean;
  checkServiceability(input: ServiceabilityInput): Promise<{ serviceable: boolean }>;
  getRates(input: ServiceabilityInput): Promise<CourierRate[]>;
  createShipment(input: CreateShipmentInput): Promise<Booking>;
  /** The shipping label as PDF bytes (null when the provider has none, e.g. manual). */
  generateLabel(b: Booking): Promise<Uint8Array | null>;
  /** Ask for a pickup on (or after) `date` (YYYY-MM-DD, IST). */
  schedulePickup(b: Booking, opts: { date: string; pickupRef: string | null }): Promise<void>;
  track(b: Booking): Promise<TrackingEvent[]>;
  cancel(b: Booking): Promise<void>;
  /** NDR decision sent to the courier (reattempt or return); not every provider supports it. */
  ndrAction?(b: Booking, action: NdrAction, note: string): Promise<void>;
  /** True when the webhook request carries the token / signature we configured. */
  verifyWebhook(headers: Headers, rawBody: string): boolean;
  parseWebhook(rawBody: string): TrackingUpdate;
}

export class ShippingProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly provider?: ProviderName,
  ) {
    super(message);
    this.name = 'ShippingProviderError';
  }
}
