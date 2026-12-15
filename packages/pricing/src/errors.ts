/** Invalid pricing input or configuration (a programming/config error, not a customer error). */
export class PricingError extends Error {
  constructor(
    public readonly code: 'no_shipping_rule' | 'unknown_shipment' | 'invalid_line',
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'PricingError';
  }
}
