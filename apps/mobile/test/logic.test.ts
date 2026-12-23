import { describe, expect, it } from 'vitest';
import {
  appRouteForSitePath,
  availableModes,
  categoryIcon,
  defaultBooklistPicks,
  paymentChoices,
  pctFromBp,
  pickedTotalPaise,
  idempotencyKey,
  initialMode,
  parsePickupScan,
  pickupQrPayload,
  routeForUrl,
  tenDigitPhone,
} from '../lib/logic';

const g = (role: string) => ({ role, locationId: 'loc' });

describe('modes', () => {
  it('everyone can shop; staff and agents get their modes', () => {
    expect(availableModes([])).toEqual(['customer']);
    expect(availableModes([g('store_staff')])).toEqual(['customer', 'store']);
    expect(availableModes([g('delivery_agent')])).toEqual(['customer', 'agent']);
    expect(availableModes([g('central_admin')])).toEqual(['customer', 'store']);
  });

  it('opens staff in their work mode, keeps a saved choice, ignores a stale one', () => {
    expect(initialMode(null, [])).toBe('customer');
    expect(initialMode(null, [g('store_manager')])).toBe('store');
    expect(initialMode(null, [g('delivery_agent')])).toBe('agent');
    expect(initialMode(null, [g('super_admin')])).toBe('customer');
    expect(initialMode('customer', [g('store_staff')])).toBe('customer');
    expect(initialMode('agent', [g('store_staff')])).toBe('store');
  });
});

describe('pickup QR', () => {
  it('round-trips the payload the customer shows', () => {
    const raw = pickupQrPayload('GK-261216-00042-1', '482913');
    expect(parsePickupScan(raw)).toEqual({ ref: 'GK-261216-00042-1', code: '482913' });
  });
  it('accepts a bare 6-digit code and rejects anything else', () => {
    expect(parsePickupScan(' 123456 ')).toEqual({ ref: null, code: '123456' });
    expect(parsePickupScan('https://evil.example')).toBeNull();
    expect(parsePickupScan('GKPICKUP:GK-1:12')).toBeNull();
  });
});

describe('deep links', () => {
  it('maps app, web and bare URLs to screens', () => {
    expect(routeForUrl('gurukulam://orders/GK-261216-00042')).toBe('/orders/GK-261216-00042');
    expect(routeForUrl('gurukulam://cart')).toBe('/cart');
    expect(routeForUrl('https://store.example/orders/GK-261216-00042?x=1')).toBe(
      '/orders/GK-261216-00042',
    );
    expect(routeForUrl('/account/orders')).toBe('/orders');
    expect(routeForUrl('gurukulam://product/class-5-maths')).toBe('/product/class-5-maths');
    expect(routeForUrl('gurukulam://agent/0b9f3a52-0c1e-4b39-9d5c-3d9c1f5a7e11')).toBe(
      '/agent/0b9f3a52-0c1e-4b39-9d5c-3d9c1f5a7e11',
    );
  });
  it('ignores anything it does not know', () => {
    expect(routeForUrl(null)).toBeNull();
    expect(routeForUrl('gurukulam://admin')).toBeNull();
    expect(routeForUrl('https://evil.example/orders/../admin')).toBeNull();
    expect(routeForUrl('javascript:alert(1)')).toBeNull();
  });
});

describe('small helpers', () => {
  it('normalises Indian mobile numbers', () => {
    expect(tenDigitPhone('+91 98765 43210')).toBe('9876543210');
    expect(tenDigitPhone('09876543210')).toBe('9876543210');
    expect(tenDigitPhone('12345')).toBeNull();
    expect(tenDigitPhone('5876543210')).toBeNull();
  });
  it('makes idempotency keys the checkout schema accepts', () => {
    expect(idempotencyKey()).toMatch(/^[A-Za-z0-9_-]{8,80}$/);
  });
});

describe('parseDeliveryScan', () => {
  it('reads a delivery QR for this shipment, refuses another, accepts a bare code', async () => {
    const { deliveryQrPayload, parseDeliveryScan } = await import('../lib/logic');
    expect(parseDeliveryScan(deliveryQrPayload('GK-S-1', '123456'), 'GK-S-1')).toBe('123456');
    expect(parseDeliveryScan('GKDELIVER:GK-S-2:123456', 'GK-S-1')).toBe('other');
    expect(parseDeliveryScan(' 654321 ', 'GK-S-1')).toBe('654321');
    expect(parseDeliveryScan('GKPICKUP:GK-S-1:123456', 'GK-S-1')).toBeNull();
  });
});

describe('growth helpers', () => {
  const opts = {
    cod: { enabled: true, maxPaise: 300000 },
    payAtStore: { enabled: true, maxPaise: 500000 },
  };
  it('offers cash on delivery only with a delivery and pay at store only for pickup', () => {
    expect(paymentChoices(opts, { needsAddress: true, totalPaise: 1000 })).toEqual([
      'prepaid',
      'cod',
    ]);
    expect(paymentChoices(opts, { needsAddress: false, totalPaise: 1000 })).toEqual([
      'prepaid',
      'pay_at_store',
    ]);
    expect(paymentChoices(opts, { needsAddress: false, totalPaise: 600000 })).toEqual(['prepaid']);
    expect(
      paymentChoices(
        { ...opts, payAtStore: { enabled: false, maxPaise: 500000 } },
        { needsAddress: false, totalPaise: 1000 },
      ),
    ).toEqual(['prepaid']);
    expect(paymentChoices(null, { needsAddress: true, totalPaise: 1000 })).toEqual(['prepaid']);
    // Back-orders are paid online only (D-160).
    expect(
      paymentChoices(opts, { needsAddress: false, totalPaise: 1000, backorder: true }),
    ).toEqual(['prepaid']);
  });
  it('picks required booklist lines and totals the picks', () => {
    const lines = [
      { skuId: 'a', quantity: 2, optional: false, pricePaise: 100 },
      { skuId: 'b', quantity: 1, optional: true, pricePaise: 50 },
    ];
    expect(defaultBooklistPicks(lines)).toEqual(['a']);
    expect(pickedTotalPaise(lines, ['a', 'b'])).toBe(250);
    expect(pctFromBp(500)).toBe('5');
    expect(pctFromBp(750)).toBe('7.5');
  });
  it('opens booklist and account links in the app', () => {
    const id = '68824f1c-1d65-549f-8b3a-dfdd3159b3f2';
    expect(routeForUrl(`https://shop.example/booklists/${id}`)).toBe(`/booklists/${id}`);
    expect(routeForUrl('https://shop.example/account/rewards')).toBe('/rewards');
    expect(routeForUrl('gurukulam://preorders')).toBe('/preorders');
    expect(routeForUrl('https://shop.example/account/secret')).toBeNull();
  });
});

describe('marketing links in the app', () => {
  it('maps shop paths to app routes', () => {
    expect(appRouteForSitePath('/c/notebooks')).toBe('/category/notebooks');
    expect(appRouteForSitePath('/p/crayons-24/')).toBe('/product/crayons-24');
    expect(appRouteForSitePath('/kits/kit-blr-north-1')).toBe('/kit/kit-blr-north-1');
    expect(appRouteForSitePath('/schools/gurukulam-mysuru')).toBe('/school/gurukulam-mysuru');
    expect(appRouteForSitePath('/search?q=geometry box')).toBe('/search?q=geometry%20box');
    expect(appRouteForSitePath('/booklists')).toBe('/booklists');
    expect(appRouteForSitePath('/admin')).toBeNull();
  });
  it('guesses a category icon', () => {
    expect(categoryIcon('notebooks')).toBe('journal');
    expect(categoryIcon('uniforms')).toBe('shirt');
    expect(categoryIcon('something-else')).toBe('grid');
  });
});
