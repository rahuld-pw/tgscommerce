import { mapShiprocketStatus } from './status-maps';
import {
  type Booking,
  type CreateShipmentInput,
  type ShippingProvider,
  ShippingProviderError,
  type TrackingEvent,
  type TrackingUpdate,
} from './types';
import { type Http, httpBytes, httpJson, istDate, rupees, safeEqual, sha } from './util';

export interface ShiprocketConfig {
  email: string;
  password: string;
  /** Token Shiprocket sends back in the `x-api-key` header of webhooks (set in their panel). */
  webhookToken: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface Scan {
  date?: string;
  activity?: string;
  location?: string;
  'sr-status'?: string | number;
  'sr-status-label'?: string;
}

/** One tracking scan → our event (shared by track and webhooks). */
function scanEvent(awb: string, s: Scan): TrackingEvent {
  const label = s['sr-status-label'] ?? s.activity ?? '';
  const at = istDate(s.date);
  return {
    providerStatus: String(label || s['sr-status'] || 'UNKNOWN'),
    mapped: mapShiprocketStatus(s['sr-status-label'] ?? null, s['sr-status'] ?? null),
    at: Number.isNaN(at.getTime()) ? new Date() : at,
    location: s.location ?? null,
    note: s.activity ?? null,
    dedupeKey: `shiprocket:${awb}:${sha(`${s.date}|${label}|${s.location}|${s.activity}`)}`,
  };
}

const norm = (x: string) =>
  x
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');

/** Parse a Shiprocket tracking webhook body (also used by the fake provider). */
export function parseShiprocketWebhook(rawBody: string): TrackingUpdate {
  const b = JSON.parse(rawBody) as {
    awb?: string | number;
    current_status?: string;
    current_status_id?: number;
    shipment_status?: string;
    shipment_status_id?: number;
    current_timestamp?: string;
    scans?: Scan[];
  };
  const awb = String(b.awb ?? '');
  if (!awb) throw new ShippingProviderError('webhook without awb', 400, 'shiprocket');
  const events = (b.scans ?? []).map((s) => scanEvent(awb, s));
  const label = b.current_status ?? b.shipment_status ?? '';
  const current: TrackingEvent = {
    providerStatus: label || String(b.current_status_id ?? 'UNKNOWN'),
    mapped: mapShiprocketStatus(label, b.current_status_id ?? b.shipment_status_id ?? null),
    at: (() => {
      const d = istDate(b.current_timestamp);
      return Number.isNaN(d.getTime()) ? new Date() : d;
    })(),
    location: null,
    note: null,
    dedupeKey: `shiprocket:${awb}:current:${sha(`${b.current_timestamp}|${label}`)}`,
  };
  // The current status is authoritative; scans fill the timeline. When a scan already says the
  // same thing at the same time, that scan stands for it (else the customer sees it twice).
  const same = (b.scans ?? []).some(
    (s) => s.date === b.current_timestamp && norm(s['sr-status-label'] ?? '') === norm(label),
  );
  return {
    eventId: `${awb}:${b.current_status_id ?? label}:${b.current_timestamp ?? ''}`,
    awb,
    events: same && label ? events : [...events, current],
  };
}

export function createShiprocketProvider(cfg: ShiprocketConfig): ShippingProvider {
  const base = cfg.baseUrl ?? 'https://apiv2.shiprocket.in/v1/external';
  const h: Http = {
    fetch: cfg.fetch ?? fetch,
    timeoutMs: cfg.timeoutMs ?? 15_000,
    provider: 'shiprocket',
  };
  let token: { value: string; until: number } | null = null;

  async function login(): Promise<string> {
    const r = await httpJson<{ token?: string }>(h, `${base}/auth/login`, {
      method: 'POST',
      json: { email: cfg.email, password: cfg.password },
    });
    if (!r?.token) throw new ShippingProviderError('shiprocket login failed', 401, 'shiprocket');
    // Tokens last 10 days; renew after 9.
    token = { value: r.token, until: Date.now() + 9 * 86_400_000 };
    return r.token;
  }

  async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
    const tok = token && token.until > Date.now() ? token.value : await login();
    try {
      return await httpJson<T>(h, `${base}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${tok}` },
      });
    } catch (e) {
      if (e instanceof ShippingProviderError && e.status === 401) {
        token = null;
        return httpJson<T>(h, `${base}${path}`, {
          ...init,
          headers: { authorization: `Bearer ${await login()}` },
        });
      }
      throw e;
    }
  }

  const query = (i: { fromPincode: string; toPincode: string; weightG: number; cod: boolean }) =>
    new URLSearchParams({
      pickup_postcode: i.fromPincode,
      delivery_postcode: i.toPincode,
      weight: String(Math.max(0.1, i.weightG / 1000)),
      cod: i.cod ? '1' : '0',
    }).toString();

  type Couriers = {
    data?: {
      available_courier_companies?: {
        courier_company_id: number;
        courier_name: string;
        rate: number | string;
        estimated_delivery_days?: string | number;
        cod?: number;
      }[];
    };
  };

  return {
    name: 'shiprocket',
    label: 'Shiprocket',
    books: true,
    async checkServiceability(i) {
      const r = await api<Couriers>(`/courier/serviceability/?${query(i)}`);
      return { serviceable: (r.data?.available_courier_companies?.length ?? 0) > 0 };
    },
    async getRates(i) {
      const r = await api<Couriers>(`/courier/serviceability/?${query(i)}`);
      return (r.data?.available_courier_companies ?? [])
        .map((c) => ({
          courierId: String(c.courier_company_id),
          courierName: c.courier_name,
          ratePaise: Math.round(Number(c.rate) * 100),
          etaDays: c.estimated_delivery_days ? Number(c.estimated_delivery_days) : null,
          cod: c.cod === 1,
        }))
        .sort((a, b) => a.ratePaise - b.ratePaise);
    },
    async createShipment(i: CreateShipmentInput): Promise<Booking> {
      const [first, ...rest] = i.to.name.trim().split(/\s+/);
      const order = await api<{ order_id?: number; shipment_id?: number; status?: string }>(
        '/orders/create/adhoc',
        {
          method: 'POST',
          json: {
            order_id: i.reference,
            order_date: i.orderDate.toISOString().slice(0, 16).replace('T', ' '),
            pickup_location: i.pickupRef ?? 'Primary',
            billing_customer_name: first ?? i.to.name,
            billing_last_name: rest.join(' '),
            billing_address: i.to.line1,
            billing_address_2: i.to.line2 ?? '',
            billing_city: i.to.city,
            billing_pincode: i.to.pincode,
            billing_state: i.to.state,
            billing_country: 'India',
            billing_email: i.to.email ?? '',
            billing_phone: i.to.phone.replace(/^\+91/, ''),
            shipping_is_billing: true,
            order_items: i.items.map((it) => ({
              name: it.name.slice(0, 100),
              sku: it.sku,
              units: it.units,
              selling_price: rupees(it.unitPricePaise),
              hsn: it.hsn ?? '',
            })),
            payment_method: i.paymentMode === 'cod' ? 'COD' : 'Prepaid',
            sub_total: rupees(i.totalPaise),
            length: i.lengthCm,
            breadth: i.breadthCm,
            height: i.heightCm,
            weight: Math.max(0.1, i.weightG / 1000),
          },
        },
      );
      if (!order.shipment_id)
        throw new ShippingProviderError(
          'shiprocket did not create the shipment',
          502,
          'shiprocket',
        );
      const awb = await api<{
        awb_assign_status?: number;
        response?: { data?: { awb_code?: string; courier_name?: string } };
        message?: string;
      }>('/courier/assign/awb', {
        method: 'POST',
        json: {
          shipment_id: order.shipment_id,
          ...(i.courierId ? { courier_id: Number(i.courierId) } : {}),
        },
      });
      const code = awb.response?.data?.awb_code;
      if (!code)
        throw new ShippingProviderError(awb.message ?? 'no AWB assigned', 502, 'shiprocket');
      return {
        provider: 'shiprocket',
        providerOrderId: String(order.order_id ?? ''),
        providerShipmentId: String(order.shipment_id),
        awb: code,
        courierName: awb.response?.data?.courier_name ?? null,
        trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(code)}`,
      };
    },
    async generateLabel(b) {
      const r = await api<{ label_created?: number; label_url?: string }>(
        '/courier/generate/label',
        {
          method: 'POST',
          json: { shipment_id: [Number(b.providerShipmentId)] },
        },
      );
      if (!r.label_url) return null;
      return httpBytes(h, r.label_url);
    },
    async schedulePickup(b, opts) {
      await api('/courier/generate/pickup', {
        method: 'POST',
        json: { shipment_id: [Number(b.providerShipmentId)], pickup_date: [opts.date] },
      });
    },
    async track(b) {
      const r = await api<{
        tracking_data?: { shipment_track_activities?: Scan[] | null; track_url?: string };
      }>(`/courier/track/awb/${encodeURIComponent(b.awb)}`);
      return (r.tracking_data?.shipment_track_activities ?? []).map((s) => scanEvent(b.awb, s));
    },
    async cancel(b) {
      if (b.providerOrderId)
        await api('/orders/cancel', { method: 'POST', json: { ids: [Number(b.providerOrderId)] } });
      else await api('/orders/cancel/shipment/awbs', { method: 'POST', json: { awbs: [b.awb] } });
    },
    async ndrAction(b, action, note) {
      await api(`/ndr/${encodeURIComponent(b.awb)}/action`, {
        method: 'POST',
        json: {
          action: action === 'reattempt' ? 're-attempt' : 'return',
          comments: note.slice(0, 200),
        },
      });
    },
    verifyWebhook(headers) {
      return safeEqual(headers.get('x-api-key'), cfg.webhookToken);
    },
    parseWebhook: parseShiprocketWebhook,
  };
}
