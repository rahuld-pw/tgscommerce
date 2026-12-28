import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql, withAnonContext } from '@gk/db';
import { fromIst } from '@gk/pricing';
import { sid } from '@gk/seed';
import {
  adminCampaign,
  adminCampaigns,
  adminCoupons,
  type AdminContext,
  couponUsage,
  getKitDetail,
  getProductDetail,
  listProducts,
  quoteCart,
  quoteKit,
  resolveScopeText,
  saveCampaign,
  saveCoupon,
  saveShippingRule,
} from '../src';
import { actor, db, handle, loc, sku } from './helpers';

let admin: AdminContext;
let staff: AdminContext;
let customerId: string;
let staffId: string;

const JAN = fromIst('2027-01-10T12:00');
const FEB = fromIst('2027-02-10T12:00');
const APR = fromIst('2027-04-02T12:00');
const DEC = fromIst('2026-12-10T12:00');

beforeAll(async () => {
  admin = await actor('catalog@penpencil.test');
  staff = await actor('manager.gk-blr-n@penpencil.test');
  const [c] = (await db.execute(
    sql`select id from profiles where phone = '+919900000001'`,
  )) as unknown as { id: string }[];
  customerId = c!.id;
  staffId = staff.actor.userId;
});
afterAll(() => handle.close());

const maths1 = sku('book-mathematics-1'); // ₹190 textbook, 0% GST
const pens = sku('pens-blue'); // ₹45 stationery

describe('shelf prices follow the tier calendar', () => {
  it('PDP: Jan 20%, Feb 15%, none in April', async () => {
    const at = async (now: Date) =>
      (await getProductDetail(db, 'book-mathematics-1', { now })).skus[0]!;
    const jan = await at(JAN);
    expect(jan.pricePaise).toBe(19_000);
    expect(jan.offer).toMatchObject({ pricePaise: 15_200, label: '20% off till 31 Jan' });
    expect(jan.offer!.endsAt).toBe(fromIst('2027-02-01').toISOString());
    expect((await at(FEB)).offer?.pricePaise).toBe(16_150);
    expect((await at(APR)).offer).toBeNull();
  });

  it('listing cards carry the offer', async () => {
    const r = await listProducts(db, { categorySlug: 'textbooks', pageSize: 60 }, { now: JAN });
    const card = r.items.find((i) => i.slug === 'book-mathematics-1')!;
    expect(card.offer?.pricePaise).toBe(15_200);
    const r2 = await listProducts(db, { categorySlug: 'stationery', pageSize: 60 }, { now: JAN });
    // The textbook early bird stays out of stationery. Stationery can still carry a booklist's
    // own early-bird offer (D-128), which applies like any offer.
    const textbookSale = sid('offer:early-bird-2027');
    expect(r2.items.some((i) => i.offer?.campaignId === textbookSale)).toBe(false);
    const booklistOffers = new Set(
      (
        (await db.execute(
          sql`select offer_campaign_id as id from booklists where offer_campaign_id is not null`,
        )) as unknown as { id: string }[]
      ).map((b) => b.id),
    );
    expect(r2.items.every((i) => i.offer === null || booklistOffers.has(i.offer.campaignId))).toBe(
      true,
    );
  });

  it('kit quote applies the kit-category offer after deselection', async () => {
    const kit = await getKitDetail(db, 'kit-blr-north-1', { now: FEB });
    const eraser = kit.kit.components.find((c) => c.componentSkuId === sku('eraser'))!;
    const q = await quoteKit(db, 'kit-blr-north-1', [eraser.componentSkuId], { now: FEB });
    expect(q.offer).not.toBeNull();
    expect(q.offer!.pricePaise).toBe(
      q.pricePaise - Math.floor((q.pricePaise * 1500 * 2 + 10_000) / 20_000),
    );
  });
});

describe('quoteCart', () => {
  it('prices from the database, ignoring nothing but ids and quantities', async () => {
    const q = await quoteCart(db, {
      lines: [
        { skuId: maths1, quantity: 2 },
        { skuId: pens, quantity: 1 },
      ],
      now: JAN,
    });
    expect(q.lines[0]).toMatchObject({
      grossPaise: 38_000,
      offerDiscountPaise: 7600,
      netPaise: 30_400,
    });
    expect(q.lines[1]!.offerDiscountPaise).toBe(0);
    expect(q.totals.totalPaise).toBe(30_400 + 4500);
    expect(q.items[0]!.skuCode).toBe('BOOK-MATHEMATICS-1');
  });

  it('winter stationery offer in December, capped at ₹100 per order', async () => {
    const q = await quoteCart(db, {
      lines: [{ skuId: sku('geometry-box'), quantity: 10 }],
      now: DEC,
    });
    // 10% of ₹1350 = ₹135 → capped ₹100
    expect(q.totals.offerDiscountPaise).toBe(10_000);
  });

  it('rejects unknown SKUs and bad quantities', async () => {
    await expect(
      quoteCart(db, { lines: [{ skuId: randomUUID(), quantity: 1 }] }),
    ).rejects.toMatchObject({
      code: 'sku_unavailable',
    });
    await expect(quoteCart(db, { lines: [{ skuId: maths1, quantity: 0 }] })).rejects.toMatchObject({
      code: 'invalid',
    });
  });

  it('shipping fee and inter-state GST from the shipment', async () => {
    const bag = (await db.execute(
      sql`select s.id from skus s join products p on p.id = s.product_id where coalesce(s.gst_rate_bp, p.gst_rate_bp) = 1800 limit 1`,
    )) as unknown as { id: string }[];
    const q = await quoteCart(db, {
      lines: [{ skuId: bag[0]!.id, quantity: 1, shipmentKey: 's' }],
      shipments: [
        {
          key: 's',
          mode: 'courier',
          sellerLocationId: loc('cwh-blr'),
          placeOfSupplyState: 'Tamil Nadu',
        },
      ],
      now: APR,
    });
    const line = q.lines[0]!;
    expect(line.gst.igstPaise).toBeGreaterThan(0);
    expect(line.gst.cgstPaise).toBe(0);
    if (q.totals.merchandisePaise < 99_900)
      expect(q.shipments[0]!.chargedPaise).toBeGreaterThanOrEqual(6000);
    const t = q.totals;
    expect(t.taxablePaise + t.cgstPaise + t.sgstPaise + t.igstPaise).toBe(t.totalPaise);
    const pickup = await quoteCart(db, {
      lines: [{ skuId: bag[0]!.id, quantity: 1, shipmentKey: 'p' }],
      shipments: [
        {
          key: 'p',
          mode: 'pickup',
          sellerLocationId: loc('store-blr-north'),
          placeOfSupplyState: null,
        },
      ],
      now: APR,
    });
    expect(pickup.lines[0]!.gst.igstPaise).toBe(0);
    expect(pickup.totals.shippingPaise).toBe(0);
  });
});

describe('coupons', () => {
  // Use a SKU no other suite edits; read its price rather than assume it.
  const boxId = sku('watercolours');
  const bigCart = [{ skuId: boxId, quantity: 6 }];
  let cartPaise = 0;
  beforeAll(async () => {
    const [s] = await db
      .select()
      .from(schema.skus)
      .where(sql`id = ${boxId}`);
    cartPaise = s!.pricePaise * 6;
    expect(cartPaise).toBeGreaterThanOrEqual(50_000);
  });

  it('unknown code', async () => {
    const q = await quoteCart(db, { lines: bigCart, couponCode: 'nope', now: APR });
    expect(q.couponProblem).toEqual({ code: 'not_found' });
    expect(q.coupon).toBeNull();
  });

  it('WELCOME50: login, min order, first order, per-user limit', async () => {
    const small = [{ skuId: pens, quantity: 1 }];
    const anon = await quoteCart(db, { lines: bigCart, couponCode: 'welcome50', now: APR });
    expect(anon.couponProblem?.code).toBe('login_required');
    const tooSmall = await quoteCart(db, {
      lines: small,
      couponCode: 'WELCOME50',
      userId: customerId,
      now: APR,
    });
    expect(tooSmall.couponProblem).toEqual({ code: 'min_order', minOrderPaise: 50_000 });
    const ok = await quoteCart(db, {
      lines: bigCart,
      couponCode: 'WELCOME50',
      userId: customerId,
      now: APR,
    });
    expect(ok.coupon).toMatchObject({ code: 'WELCOME50', discountPaise: 5000 });
    expect(ok.totals.totalPaise).toBe(cartPaise - 5000);

    // A confirmed redemption uses up the per-user limit; a reserved one only while its checkout lives.
    const [c] = await db
      .select()
      .from(schema.coupons)
      .where(sql`code = 'WELCOME50'`);
    await db.insert(schema.couponRedemptions).values({
      couponId: c!.id,
      userId: customerId,
      checkoutSessionId: randomUUID(),
      discountPaise: 5000,
      status: 'confirmed',
    });
    const used = await quoteCart(db, {
      lines: bigCart,
      couponCode: 'WELCOME50',
      userId: customerId,
      now: APR,
    });
    expect(used.couponProblem?.code).toBe('per_user_limit_reached');
    expect((await couponUsage(db, c!.id, customerId)).userUsed).toBe(1);
    await db.delete(schema.couponRedemptions).where(sql`coupon_id = ${c!.id}`);
  });

  it('PENPENCIL10: school families only; best of both against a non-stackable offer', async () => {
    const other = await quoteCart(db, {
      lines: bigCart,
      couponCode: 'PENPENCIL10',
      userId: staffId,
      now: APR,
    });
    expect(other.couponProblem?.code).toBe('school_not_eligible');
    const ok = await quoteCart(db, {
      lines: bigCart,
      couponCode: 'PENPENCIL10',
      userId: customerId,
      now: APR,
    });
    expect(ok.totals.couponDiscountPaise).toBe(Math.min(20_000, Math.round(cartPaise / 10)));
    // January: textbook has 20% off (not stackable) and the coupon is 10% → the offer stays.
    const jan = await quoteCart(db, {
      lines: [{ skuId: maths1, quantity: 1 }],
      couponCode: 'PENPENCIL10',
      userId: customerId,
      now: JAN,
    });
    expect(jan.totals.totalPaise).toBe(15_200);
    expect(jan.couponProblem?.code).toBe('not_combinable');
  });

  it('coupons are not readable without the service connection', async () => {
    const rows = await withAnonContext(db, (tx) => tx.select().from(schema.coupons));
    expect(rows).toHaveLength(0);
  });
});

describe('admin pricing', () => {
  it('creates a campaign with tiers and scopes, audited, live immediately', async () => {
    const { id } = await saveCampaign(admin, {
      name: 'Test uniforms sale',
      priority: 1,
      stackableWithCoupons: true,
      combinable: false,
      active: true,
      tiers: [
        {
          startsAt: fromIst('2030-01-01'),
          endsAt: fromIst('2030-01-15'),
          discountType: 'flat',
          value: 1000,
          label: '₹10 off',
        },
        { startsAt: fromIst('2030-01-15'), endsAt: null, discountType: 'percent', value: 500 },
      ],
      scopes: [{ scope: 'sku', refId: maths1 }],
    });
    const detail = await adminCampaign(admin, id!);
    expect(detail.tiers).toHaveLength(2);
    expect(detail.scopes[0]).toMatchObject({ scope: 'sku', key: 'BOOK-MATHEMATICS-1' });
    const pdp = await getProductDetail(db, 'book-mathematics-1', { now: fromIst('2030-01-02') });
    expect(pdp.skus[0]!.offer?.pricePaise).toBe(18_000);
    const [a] = (await db.execute(
      sql`select action from audit_logs where entity_id = ${id} order by created_at desc limit 1`,
    )) as unknown as { action: string }[];
    expect(a!.action).toBe('offer_campaign.create');
    const list = await adminCampaigns(admin, fromIst('2029-12-01'));
    expect(list.find((c) => c.id === id)?.state).toBe('scheduled');
    // Update: replace tiers.
    await saveCampaign(admin, {
      id,
      name: 'Test uniforms sale',
      tiers: [
        { startsAt: fromIst('2030-02-01'), endsAt: null, discountType: 'percent', value: 1000 },
      ],
      scopes: [{ scope: 'all' }],
    });
    expect((await adminCampaign(admin, id!)).tiers).toHaveLength(1);
    await db.delete(schema.offerCampaigns).where(sql`id = ${id}`);
  });

  it('rejects overlapping tiers, unknown targets and non-admins', async () => {
    const base = {
      name: 'Bad',
      tiers: [
        {
          startsAt: fromIst('2030-01-01'),
          endsAt: fromIst('2030-02-01'),
          discountType: 'percent' as const,
          value: 1000,
        },
        {
          startsAt: fromIst('2030-01-20'),
          endsAt: null,
          discountType: 'percent' as const,
          value: 500,
        },
      ],
      scopes: [{ scope: 'all' as const }],
    };
    await expect(saveCampaign(admin, base)).rejects.toMatchObject({ code: 'invalid' });
    await expect(
      saveCampaign(admin, {
        ...base,
        tiers: [base.tiers[0]!],
        scopes: [{ scope: 'category', refId: randomUUID() }],
      }),
    ).rejects.toMatchObject({ code: 'invalid' });
    const mgr = await actor('manager.gk-blr-n@penpencil.test');
    if (mgr)
      await expect(saveCampaign(mgr, { ...base, tiers: [base.tiers[0]!] })).rejects.toMatchObject({
        code: 'forbidden',
      });
  });

  it('coupon CRUD: code is case-insensitive unique, counts show in the list', async () => {
    const input = {
      code: 'test-flat',
      type: 'flat' as const,
      value: 2000,
      startsAt: fromIst('2026-01-01'),
      scopes: [{ scope: 'category' as const, refId: sid('cat:stationery') }],
    };
    const { id } = await saveCoupon(admin, input);
    await expect(saveCoupon(admin, { ...input, code: 'TEST-FLAT' })).rejects.toMatchObject({
      code: 'conflict',
    });
    const q = await quoteCart(db, {
      lines: [
        { skuId: pens, quantity: 2 },
        { skuId: maths1, quantity: 1 },
      ],
      couponCode: 'Test-Flat',
      now: APR,
    });
    expect(q.coupon?.lineIds).toEqual(['0']);
    expect(q.totals.couponDiscountPaise).toBe(2000);
    const rows = await adminCoupons(admin);
    expect(rows.find((r) => r.id === id)).toMatchObject({ code: 'TEST-FLAT', confirmed: 0 });
    await saveCoupon(admin, { ...input, id, active: false });
    const off = await quoteCart(db, {
      lines: [{ skuId: pens, quantity: 2 }],
      couponCode: 'TEST-FLAT',
      now: APR,
    });
    expect(off.couponProblem?.code).toBe('inactive');
    await expect(
      saveCoupon(admin, { ...input, code: 'SEG', allowedSegments: ['vip'] }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  it('scope text round-trips and reports unknown targets by line', async () => {
    const scopes = await resolveScopeText(
      admin,
      'all\ncategory: Textbooks\nsku: book-mathematics-1\nkit: kit-blr-north-1\nschool: penpencil-bengaluru-north\ngrade: 5',
    );
    expect(scopes.map((s) => s.scope)).toEqual([
      'all',
      'category',
      'sku',
      'kit',
      'school',
      'grade',
    ]);
    expect(scopes[2]!.refId).toBe(maths1);
    await expect(resolveScopeText(admin, 'all\ncategory: nope\nbogus')).rejects.toThrow(
      /line 2.*nope.*line 3|line 3.*line 2/,
    );
  });

  it('shipping rule change applies to the next quote', async () => {
    const { id } = await saveShippingRule(admin, {
      mode: 'own_delivery',
      feePaise: 1000,
      priority: 10,
    });
    const q = await quoteCart(db, {
      lines: [{ skuId: pens, quantity: 1, shipmentKey: 's' }],
      shipments: [
        {
          key: 's',
          mode: 'own_delivery',
          sellerLocationId: loc('store-blr-north'),
          placeOfSupplyState: 'Karnataka',
        },
      ],
      now: APR,
    });
    expect(q.shipments[0]).toMatchObject({ ruleId: id, chargedPaise: 1000 });
    await saveShippingRule(admin, {
      id,
      mode: 'own_delivery',
      feePaise: 1000,
      priority: 10,
      active: false,
    });
  });
});
