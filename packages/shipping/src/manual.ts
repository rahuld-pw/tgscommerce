import { type ShippingProvider, ShippingProviderError } from './types';

/**
 * Staff book the parcel with any courier themselves and type the AWB, courier and tracking URL.
 * No label, no tracking feed: staff (or an admin) move the shipment along by hand.
 */
export function createManualProvider(): ShippingProvider {
  return {
    name: 'manual',
    label: 'Manual entry',
    books: false,
    async checkServiceability() {
      return { serviceable: true };
    },
    async getRates() {
      return [];
    },
    async createShipment(i) {
      const m = i.manual;
      if (!m?.awb.trim() || !m.courierName.trim())
        throw new ShippingProviderError('enter the AWB and the courier', 422, 'manual');
      return {
        provider: 'manual',
        providerOrderId: null,
        providerShipmentId: null,
        awb: m.awb.trim(),
        courierName: m.courierName.trim(),
        trackingUrl: m.trackingUrl?.trim() || null,
      };
    },
    async generateLabel() {
      return null;
    },
    async schedulePickup() {},
    async track() {
      return [];
    },
    async cancel() {},
    verifyWebhook() {
      return false;
    },
    parseWebhook() {
      throw new ShippingProviderError('manual shipments have no webhooks', 400, 'manual');
    },
  };
}
