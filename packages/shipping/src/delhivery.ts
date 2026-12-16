import { mapDelhiveryStatus } from './status-maps';
import {
  type Booking,
  type CreateShipmentInput,
  type ShippingProvider,
  ShippingProviderError,
  type TrackingEvent,
  type TrackingUpdate,
} from './types';
import { type Http, httpBytes, httpJson, istDate, rupees, safeEqual, sha } from './util';

export interface DelhiveryConfig {
  apiToken: string;
  /** Token Delhivery is configured to send in the `authorization` header of push updates. */
  webhookToken: string;
  /** https://track.delhivery.com (production) or https://staging-express.delhivery.com. */
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface DlvStatus {
  Status?: string;
  StatusType?: string;
  StatusDateTime?: string;
  StatusLocation?: string;
  Instructions?: string;
  StatusCode?: string;
}
interface DlvScan {
  ScanDetail?: {
    Scan?: string;
    ScanType?: string;
    ScanDateTime?: string;
    ScannedLocation?: string;
    Instructions?: string;
    StatusCode?: string;
  };
}

function event(awb: string, s: DlvStatus): TrackingEvent {
  const at = istDate(s.StatusDateTime);
  return {
    providerStatus: [s.StatusType, s.Status].filter(Boolean).join(' ') || 'UNKNOWN',
    mapped: mapDelhiveryStatus(s.StatusType, s.Status, s.StatusCode),
    at: Number.isNaN(at.getTime()) ? new Date() : at,
    location: s.StatusLocation ?? null,
    note: s.Instructions ?? null,
    dedupeKey: `delhivery:${awb}:${sha(`${s.StatusDateTime}|${s.StatusType}|${s.Status}|${s.StatusCode}`)}`,
  };
}

const scanToStatus = (d: NonNullable<DlvScan['ScanDetail']>): DlvStatus => ({
  Status: d.Scan,
  StatusType: d.ScanType,
  StatusDateTime: d.ScanDateTime,
  StatusLocation: d.ScannedLocation,
  Instructions: d.Instructions,
  StatusCode: d.StatusCode,
});

/** Delhivery push update: `{ Shipment: { AWB, Status: {…} } }`. */
export function parseDelhiveryWebhook(rawBody: string): TrackingUpdate {
  const b = JSON.parse(rawBody) as { Shipment?: { AWB?: string; Status?: DlvStatus } };
  const awb = String(b.Shipment?.AWB ?? '');
  if (!awb || !b.Shipment?.Status)
    throw new ShippingProviderError('webhook without AWB/status', 400, 'delhivery');
  const e = event(awb, b.Shipment.Status);
  return { eventId: e.dedupeKey, awb, events: [e] };
}

export function createDelhiveryProvider(cfg: DelhiveryConfig): ShippingProvider {
  const base = cfg.baseUrl ?? 'https://track.delhivery.com';
  const h: Http = {
    fetch: cfg.fetch ?? fetch,
    timeoutMs: cfg.timeoutMs ?? 15_000,
    provider: 'delhivery',
  };
  const auth = { authorization: `Token ${cfg.apiToken}` };
  const get = <T>(path: string) => httpJson<T>(h, `${base}${path}`, { headers: auth });
  const post = <T>(path: string, json: unknown) =>
    httpJson<T>(h, `${base}${path}`, { method: 'POST', json, headers: auth });

  return {
    name: 'delhivery',
    label: 'Delhivery',
    books: true,
    async checkServiceability(i) {
      const r = await get<{
        delivery_codes?: { postal_code?: { pin?: number; pre_paid?: string; cod?: string } }[];
      }>(`/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(i.toPincode)}`);
      const pc = r.delivery_codes?.[0]?.postal_code;
      return { serviceable: !!pc && (i.cod ? pc.cod === 'Y' : pc.pre_paid === 'Y') };
    },
    async getRates(i) {
      const q = new URLSearchParams({
        md: 'S',
        ss: 'Delivered',
        o_pin: i.fromPincode,
        d_pin: i.toPincode,
        cgm: String(Math.max(1, Math.round(i.weightG))),
        pt: i.cod ? 'COD' : 'Pre-paid',
      });
      const r = await get<{ total_amount?: number }[]>(`/api/kinko/v1/invoice/charges/.json?${q}`);
      const total = r?.[0]?.total_amount;
      return total == null
        ? []
        : [
            {
              courierId: 'surface',
              courierName: 'Delhivery Surface',
              ratePaise: Math.round(total * 100),
              etaDays: null,
              cod: i.cod,
            },
          ];
    },
    async createShipment(i: CreateShipmentInput): Promise<Booking> {
      const data = {
        shipments: [
          {
            name: i.to.name,
            add: [i.to.line1, i.to.line2].filter(Boolean).join(', '),
            pin: i.to.pincode,
            city: i.to.city,
            state: i.to.state,
            country: 'India',
            phone: i.to.phone.replace(/^\+91/, ''),
            order: i.reference,
            payment_mode: i.paymentMode === 'cod' ? 'COD' : 'Prepaid',
            cod_amount: i.paymentMode === 'cod' ? rupees(i.codAmountPaise) : 0,
            total_amount: rupees(i.totalPaise),
            products_desc: i.items
              .map((x) => `${x.name} x${x.units}`)
              .join(', ')
              .slice(0, 200),
            quantity: i.items.reduce((a, x) => a + x.units, 0),
            weight: Math.max(1, Math.round(i.weightG)),
            shipment_length: i.lengthCm,
            shipment_width: i.breadthCm,
            shipment_height: i.heightCm,
            seller_name: i.from.name,
            seller_add: i.from.line1,
          },
        ],
        pickup_location: { name: i.pickupRef ?? i.from.name },
      };
      const r = await httpJson<{
        success?: boolean;
        packages?: { waybill?: string; status?: string; remarks?: string[] | string }[];
        rmk?: string;
      }>(h, `${base}/api/cmu/create.json`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/x-www-form-urlencoded' },
        body: `format=json&data=${encodeURIComponent(JSON.stringify(data))}`,
      });
      const p = r.packages?.[0];
      if (!p?.waybill || (p.status && p.status !== 'Success')) {
        const why = Array.isArray(p?.remarks) ? p.remarks.join('; ') : (p?.remarks ?? r.rmk);
        throw new ShippingProviderError(
          why || 'delhivery did not create the shipment',
          502,
          'delhivery',
        );
      }
      return {
        provider: 'delhivery',
        providerOrderId: null,
        providerShipmentId: null,
        awb: p.waybill,
        courierName: 'Delhivery',
        trackingUrl: `https://www.delhivery.com/track/package/${encodeURIComponent(p.waybill)}`,
      };
    },
    async generateLabel(b) {
      const r = await get<{ packages?: { pdf_download_link?: string }[] }>(
        `/api/p/packing_slip?wbns=${encodeURIComponent(b.awb)}&pdf=true`,
      );
      const link = r.packages?.[0]?.pdf_download_link;
      return link ? httpBytes(h, link) : null;
    },
    async schedulePickup(b, opts) {
      await post('/fm/request/new/', {
        pickup_date: opts.date,
        pickup_time: '14:00:00',
        pickup_location: opts.pickupRef,
        expected_package_count: 1,
      });
    },
    async track(b) {
      const r = await get<{
        ShipmentData?: { Shipment?: { Status?: DlvStatus; Scans?: DlvScan[] } }[];
      }>(`/api/v1/packages/json/?waybill=${encodeURIComponent(b.awb)}`);
      const sh = r.ShipmentData?.[0]?.Shipment;
      if (!sh) return [];
      const scans = (sh.Scans ?? [])
        .map((s) => s.ScanDetail)
        .filter((d): d is NonNullable<DlvScan['ScanDetail']> => !!d)
        .map((d) => event(b.awb, scanToStatus(d)));
      return sh.Status ? [...scans, event(b.awb, sh.Status)] : scans;
    },
    async cancel(b) {
      await post('/api/p/edit', { waybill: b.awb, cancellation: 'true' });
    },
    verifyWebhook(headers) {
      const v = headers.get('authorization') ?? '';
      return safeEqual(v.replace(/^(Token|Bearer)\s+/i, ''), cfg.webhookToken);
    },
    parseWebhook: parseDelhiveryWebhook,
  };
}
