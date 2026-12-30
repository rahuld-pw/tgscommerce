import { describe, expect, it } from 'vitest';
import {
  createDelhiveryProvider,
  createFakeShippingProvider,
  createManualProvider,
  createShipping,
  createShiprocketProvider,
  type CreateShipmentInput,
  fakeScanBody,
  fakeShippingToken,
  mapDelhiveryStatus,
  mapShiprocketStatus,
} from '../src';
import { istDate } from '../src/util';

type Call = { url: string; init: RequestInit };

/** A fetch double: routes by URL substring, records calls. */
function mockFetch(
  routes: [string, (c: Call) => { status?: number; json?: unknown; bytes?: Uint8Array }][],
) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const c = { url, init };
    calls.push(c);
    const r = routes.find(([p]) => url.includes(p));
    if (!r) return new Response('not found', { status: 404 });
    const out = r[1](c);
    if (out.bytes)
      return new Response(out.bytes as unknown as ArrayBuffer, { status: out.status ?? 200 });
    return new Response(JSON.stringify(out.json ?? {}), { status: out.status ?? 200 });
  }) as typeof fetch;
  return { fn, calls };
}

const parcel: CreateShipmentInput = {
  reference: 'GK-261216-00001-1',
  orderDate: new Date('2026-12-16T05:00:00Z'),
  pickupRef: 'GK-BLR-N',
  from: {
    name: 'PenPencil North',
    phone: '9800000000',
    line1: 'School Rd',
    city: 'Bengaluru',
    state: 'Karnataka',
    pincode: '560094',
  },
  to: {
    name: 'Asha Rao',
    phone: '+919876543210',
    line1: '1 MG Road',
    city: 'Mysuru',
    state: 'Karnataka',
    pincode: '570001',
  },
  items: [{ name: 'Uniform shirt', sku: 'SHIRT-22', units: 2, unitPricePaise: 35000 }],
  paymentMode: 'prepaid',
  codAmountPaise: 0,
  totalPaise: 70000,
  weightG: 600,
  lengthCm: 30,
  breadthCm: 25,
  heightCm: 5,
};

describe('status maps', () => {
  it('maps Shiprocket labels and ids', () => {
    expect(mapShiprocketStatus('PICKED UP')).toBe('picked_up_by_courier');
    expect(mapShiprocketStatus('Out For Delivery')).toBe('out_for_delivery');
    expect(mapShiprocketStatus('UNDELIVERED')).toBe('ndr');
    expect(mapShiprocketStatus('RTO IN TRANSIT')).toBe('rto_initiated');
    expect(mapShiprocketStatus('RTO Delivered')).toBe('rto_delivered');
    expect(mapShiprocketStatus(null, 7)).toBe('delivered');
    expect(mapShiprocketStatus('Shipment Booked', 52)).toBeNull();
    expect(mapShiprocketStatus('LOST')).toBeNull();
  });
  it('maps Delhivery status types', () => {
    expect(mapDelhiveryStatus('UD', 'Manifested')).toBeNull();
    expect(mapDelhiveryStatus('UD', 'In Transit')).toBe('in_transit');
    expect(mapDelhiveryStatus('UD', 'Dispatched')).toBe('out_for_delivery');
    expect(mapDelhiveryStatus('UD', 'Pending', 'EOD-74')).toBe('ndr');
    expect(mapDelhiveryStatus('DL', 'Delivered')).toBe('delivered');
    expect(mapDelhiveryStatus('RT', 'In Transit')).toBe('rto_initiated');
    expect(mapDelhiveryStatus('DL', 'RTO')).toBe('rto_delivered');
    expect(mapDelhiveryStatus('CN', 'Cancelled')).toBe('cancelled');
  });
  it('reads IST provider times', () => {
    expect(istDate('2026-12-16 10:30:00').toISOString()).toBe('2026-12-16T05:00:00.000Z');
    expect(istDate('16 12 2026 10:30:00').toISOString()).toBe('2026-12-16T05:00:00.000Z');
    expect(istDate('2026-12-16T10:30:00+05:30').toISOString()).toBe('2026-12-16T05:00:00.000Z');
  });
});

describe('shiprocket', () => {
  it('logs in, creates the order, assigns an AWB and re-logs in on 401', async () => {
    let logins = 0;
    let first401 = true;
    const m = mockFetch([
      ['/auth/login', () => ({ json: { token: `tok${++logins}` } })],
      [
        '/orders/create/adhoc',
        () => ({ json: { order_id: 111, shipment_id: 222, status: 'NEW' } }),
      ],
      [
        '/courier/assign/awb',
        () => ({
          json: {
            awb_assign_status: 1,
            response: { data: { awb_code: 'SR123', courier_name: 'Xpress' } },
          },
        }),
      ],
      [
        '/courier/serviceability',
        () => {
          if (first401) {
            first401 = false;
            return { status: 401, json: { message: 'Token expired' } };
          }
          return {
            json: {
              data: {
                available_courier_companies: [
                  {
                    courier_company_id: 2,
                    courier_name: 'B',
                    rate: '90.5',
                    estimated_delivery_days: '3',
                  },
                  {
                    courier_company_id: 1,
                    courier_name: 'A',
                    rate: 60,
                    estimated_delivery_days: 5,
                    cod: 1,
                  },
                ],
              },
            },
          };
        },
      ],
      [
        '/courier/generate/label',
        () => ({ json: { label_created: 1, label_url: 'https://cdn.example/l.pdf' } }),
      ],
      ['cdn.example/l.pdf', () => ({ bytes: new TextEncoder().encode('%PDF-1.4 label') })],
    ]);
    const p = createShiprocketProvider({
      email: 'e',
      password: 'p',
      webhookToken: 'w',
      fetch: m.fn,
    });
    const b = await p.createShipment(parcel);
    expect(b).toMatchObject({
      awb: 'SR123',
      providerOrderId: '111',
      providerShipmentId: '222',
      courierName: 'Xpress',
    });
    const body = JSON.parse(String(m.calls.find((c) => c.url.includes('adhoc'))!.init.body));
    expect(body).toMatchObject({
      order_id: parcel.reference,
      pickup_location: 'GK-BLR-N',
      billing_customer_name: 'Asha',
      billing_last_name: 'Rao',
      billing_phone: '9876543210',
      payment_method: 'Prepaid',
      sub_total: 700,
      weight: 0.6,
    });
    expect(body.order_items[0]).toMatchObject({ sku: 'SHIRT-22', units: 2, selling_price: 350 });
    const rates = await p.getRates({
      fromPincode: '560094',
      toPincode: '570001',
      weightG: 600,
      cod: false,
    });
    expect(rates.map((r) => [r.courierName, r.ratePaise])).toEqual([
      ['A', 6000],
      ['B', 9050],
    ]);
    expect(logins).toBe(2);
    const pdf = await p.generateLabel(b);
    expect(new TextDecoder().decode(pdf!).startsWith('%PDF')).toBe(true);
  });

  it('verifies the webhook token and parses scans', () => {
    const p = createShiprocketProvider({ email: 'e', password: 'p', webhookToken: 'secret-token' });
    const raw = JSON.stringify({
      awb: 'SR123',
      current_status: 'OUT FOR DELIVERY',
      current_status_id: 17,
      current_timestamp: '2026-12-17 09:00:00',
      scans: [
        {
          date: '2026-12-16 18:00:00',
          activity: 'Bag received',
          location: 'BLR hub',
          'sr-status-label': 'IN TRANSIT',
        },
      ],
    });
    expect(p.verifyWebhook(new Headers({ 'x-api-key': 'secret-token' }), raw)).toBe(true);
    expect(p.verifyWebhook(new Headers({ 'x-api-key': 'nope' }), raw)).toBe(false);
    expect(p.verifyWebhook(new Headers(), raw)).toBe(false);
    const u = p.parseWebhook(raw);
    expect(u.awb).toBe('SR123');
    expect(u.events.map((e) => e.mapped)).toEqual(['in_transit', 'out_for_delivery']);
    expect(u.events[0]!.location).toBe('BLR hub');
    expect(u.events[1]!.at.toISOString()).toBe('2026-12-17T03:30:00.000Z');
    // Same body → same keys (idempotent).
    expect(p.parseWebhook(raw).eventId).toBe(u.eventId);
  });
});

describe('delhivery', () => {
  it('creates with a form body and parses tracking', async () => {
    const m = mockFetch([
      [
        '/api/cmu/create.json',
        () => ({ json: { success: true, packages: [{ waybill: 'DL999', status: 'Success' }] } }),
      ],
      [
        '/api/v1/packages/json/',
        () => ({
          json: {
            ShipmentData: [
              {
                Shipment: {
                  Status: {
                    Status: 'Dispatched',
                    StatusType: 'UD',
                    StatusDateTime: '2026-12-18T09:00:00',
                    StatusLocation: 'Mysuru',
                  },
                  Scans: [
                    {
                      ScanDetail: {
                        Scan: 'In Transit',
                        ScanType: 'UD',
                        ScanDateTime: '2026-12-17T20:00:00',
                        ScannedLocation: 'BLR',
                      },
                    },
                  ],
                },
              },
            ],
          },
        }),
      ],
      [
        '/c/api/pin-codes/json/',
        () => ({
          json: { delivery_codes: [{ postal_code: { pin: 570001, pre_paid: 'Y', cod: 'N' } }] },
        }),
      ],
    ]);
    const p = createDelhiveryProvider({ apiToken: 'T', webhookToken: 'W', fetch: m.fn });
    const b = await p.createShipment({ ...parcel, paymentMode: 'cod', codAmountPaise: 70000 });
    expect(b.awb).toBe('DL999');
    const call = m.calls[0]!;
    expect((call.init.headers as Record<string, string>).authorization).toBe('Token T');
    const data = JSON.parse(
      decodeURIComponent(String(call.init.body).replace(/^format=json&data=/, '')),
    );
    expect(data.shipments[0]).toMatchObject({
      order: parcel.reference,
      payment_mode: 'COD',
      cod_amount: 700,
      pin: '570001',
    });
    const ev = await p.track(b);
    expect(ev.map((e) => e.mapped)).toEqual(['in_transit', 'out_for_delivery']);
    expect(
      (
        await p.checkServiceability({
          fromPincode: '560094',
          toPincode: '570001',
          weightG: 500,
          cod: true,
        })
      ).serviceable,
    ).toBe(false);
  });

  it('surfaces booking errors', async () => {
    const m = mockFetch([
      [
        '/api/cmu/create.json',
        () => ({
          json: {
            success: false,
            packages: [{ status: 'Fail', remarks: ['Pincode not serviceable'] }],
          },
        }),
      ],
    ]);
    const p = createDelhiveryProvider({ apiToken: 'T', webhookToken: 'W', fetch: m.fn });
    await expect(p.createShipment(parcel)).rejects.toThrow('Pincode not serviceable');
  });

  it('verifies push updates', () => {
    const p = createDelhiveryProvider({ apiToken: 'T', webhookToken: 'W' });
    const raw = JSON.stringify({
      Shipment: {
        AWB: 'DL999',
        Status: { Status: 'Delivered', StatusType: 'DL', StatusDateTime: '2026-12-18T12:00:00' },
      },
    });
    expect(p.verifyWebhook(new Headers({ authorization: 'Token W' }), raw)).toBe(true);
    expect(p.verifyWebhook(new Headers({ authorization: 'Token X' }), raw)).toBe(false);
    expect(p.parseWebhook(raw).events[0]!.mapped).toBe('delivered');
  });
});

describe('fake, manual and the factory', () => {
  it('fake books, labels and accepts its own simulated scans', async () => {
    const p = createFakeShippingProvider({ secret: 's' });
    const b = await p.createShipment(parcel);
    expect(b.awb).toMatch(/^FK\d+$/);
    const pdf = new TextDecoder().decode((await p.generateLabel(b))!);
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain(b.awb);
    const raw = fakeScanBody(b.awb, 'DELIVERED');
    expect(p.verifyWebhook(new Headers({ 'x-api-key': fakeShippingToken('s') }), raw)).toBe(true);
    expect(p.parseWebhook(raw).events.at(-1)!.mapped).toBe('delivered');
    // The scan and the current status say the same thing: one event, not two (D-202).
    expect(p.parseWebhook(raw).events).toHaveLength(1);
  });

  it('manual needs an AWB and a courier', async () => {
    const p = createManualProvider();
    await expect(p.createShipment(parcel)).rejects.toThrow(/AWB/);
    const b = await p.createShipment({ ...parcel, manual: { awb: ' AB12 ', courierName: 'DTDC' } });
    expect(b).toMatchObject({ provider: 'manual', awb: 'AB12', courierName: 'DTDC' });
  });

  it('builds the configured list, manual last', () => {
    expect(createShipping({ SESSION_SECRET: 's' }).list.map((p) => p.name)).toEqual([
      'fake',
      'manual',
    ]);
    expect(() => createShipping({ SESSION_SECRET: 's', SHIPPING_PROVIDERS: 'shiprocket' })).toThrow(
      /SHIPROCKET/,
    );
    const s = createShipping({
      SESSION_SECRET: 's',
      SHIPPING_PROVIDERS: 'delhivery,fake',
      DELHIVERY_API_TOKEN: 't',
      DELHIVERY_WEBHOOK_TOKEN: 'w',
    });
    expect(s.default.name).toBe('delhivery');
    expect(s.get('manual')?.books).toBe(false);
  });
});
