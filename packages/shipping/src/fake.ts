import { createHmac, randomInt } from 'node:crypto';
import { textPdf } from './pdf';
import { parseShiprocketWebhook } from './shiprocket';
import type { ShippingProvider } from './types';
import { safeEqual } from './util';

/** Token the fake provider expects in `x-api-key` (derived like the fake payments secret). */
export const fakeShippingToken = (secret: string) =>
  createHmac('sha256', secret).update('gk-fake-shipping').digest('hex');

/** A Shiprocket-shaped webhook body for one status (dev "simulate scan" and tests). */
export function fakeScanBody(awb: string, label: string, at = new Date()): string {
  const ist = new Date(at.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
  return JSON.stringify({
    awb,
    current_status: label,
    current_timestamp: ist,
    scans: [{ date: ist, activity: label, location: 'Test hub', 'sr-status-label': label }],
  });
}

/** Dev/CI courier: books instantly, prints a simple label, tracks only via simulated webhooks. */
export function createFakeShippingProvider(cfg: { secret: string }): ShippingProvider {
  const token = fakeShippingToken(cfg.secret);
  return {
    name: 'fake',
    label: 'Test courier',
    books: true,
    async checkServiceability() {
      return { serviceable: true };
    },
    async getRates(i) {
      const kg = Math.max(1, Math.ceil(i.weightG / 500));
      return [
        {
          courierId: 'fake-surface',
          courierName: 'Test Surface',
          ratePaise: 4000 * kg,
          etaDays: 4,
          cod: true,
        },
        {
          courierId: 'fake-air',
          courierName: 'Test Air',
          ratePaise: 7000 * kg,
          etaDays: 2,
          cod: false,
        },
      ];
    },
    async createShipment(i) {
      const awb = `FK${Date.now().toString().slice(-8)}${randomInt(100, 999)}`;
      return {
        provider: 'fake',
        providerOrderId: `fo_${i.reference}`,
        providerShipmentId: `fs_${i.reference}`,
        awb,
        courierName: i.courierId === 'fake-air' ? 'Test Air' : 'Test Surface',
        trackingUrl: null,
      };
    },
    async generateLabel(b) {
      return textPdf(['TEST LABEL - NOT FOR SHIPPING', `AWB ${b.awb}`, b.courierName ?? '']);
    },
    async schedulePickup() {},
    async track() {
      return [];
    },
    async cancel() {},
    async ndrAction() {},
    verifyWebhook(headers) {
      return safeEqual(headers.get('x-api-key'), token);
    },
    parseWebhook(raw) {
      const u = parseShiprocketWebhook(raw);
      return {
        ...u,
        events: u.events.map((e) => ({
          ...e,
          dedupeKey: e.dedupeKey.replace(/^shiprocket:/, 'fake:'),
        })),
      };
    },
  };
}
