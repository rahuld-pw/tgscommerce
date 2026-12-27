import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import {
  acceptBulkQuote,
  addToWishlist,
  adminBulkQuote,
  closePurchaseOrder,
  counterSale,
  createPurchaseOrder,
  decideWriteOff,
  type FulfilmentActor,
  type FulfilmentDeps,
  gstReturn,
  institutionAccount,
  invoiceDocument,
  listWriteOffs,
  moderateReview,
  myBulkQuote,
  myWishlist,
  openSharedWishlist,
  poSuggestions,
  productReviews,
  purchaseOrderDetail,
  quoteBulk,
  receivePurchaseOrder,
  recordBulkPayment,
  requestBulkQuote,
  requestWriteOff,
  reviewEligibility,
  runWishlistOffers,
  saveCampaign,
  saveInstitutionAccount,
  setCampaignActive,
  sendPurchaseOrder,
  setReorderLevel,
  shareWishlist,
  submitReview,
  supplierPerformance,
  writeOffReport,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { PEPPER, payments } from './order-helper';

const NORTH = loc('store-blr-north');
const deps: FulfilmentDeps = { db, payments, pepper: PEPPER };
const run = Date.now().toString(36);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const level = async (k: string) => {
  const [r] = (await db.execute(sql`
    select on_hand::int as n, reserved::int as r from inventory_levels
     where sku_id = ${sku(k)} and location_id = ${NORTH}`)) as unknown as {
    n: number;
    r: number;
  }[];
  return { onHand: Number(r?.n ?? 0), reserved: Number(r?.r ?? 0) };
};
const productOf = async (k: string) => {
  const [r] = (await db.execute(
    sql`select product_id from skus where id = ${sku(k)}`,
  )) as unknown as {
    product_id: string;
  }[];
  return r!.product_id;
};
async function customer(name: string) {
  const id = randomUUID();
  const phone = `+9198${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  await db.execute(
    sql`insert into profiles (id, phone, full_name) values (${id}, ${phone}, ${name})`,
  );
  return {
    id,
    phone,
    fx: { kind: 'user', user: { userId: id, roles: [] } } as FulfilmentActor & { kind: 'user' },
  };
}

beforeAll(async () => {
  await setStock('pencils-hb', { 'store-blr-north': 40 });
  await setStock('crayons-24', { 'store-blr-north': 30 });
});
afterAll(() => handle.close());

describe('purchase orders (D-178)', () => {
  it('suggests what to order, then sends and receives a purchase order', async () => {
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    await setReorderLevel(manager, {
      locationId: NORTH,
      skuId: sku('pencils-hb'),
      reorderLevel: 50,
    });
    await expect(poSuggestions(staff, NORTH)).rejects.toThrow();
    const groups = await poSuggestions(manager, NORTH);
    const line = groups.flatMap((g) => g.lines).find((l) => l.skuId === sku('pencils-hb'));
    expect(line).toBeTruthy();
    expect(line!.suggestedQty).toBe(2 * 50 - line!.available);

    const po = await createPurchaseOrder(manager, {
      locationId: NORTH,
      supplierName: `Supplier ${run}`,
      supplierGstin: '29abcde1234f1z5',
      lines: [{ skuId: sku('pencils-hb'), quantity: 20, unitCostPaise: 500 }],
    });
    expect(po.poNo).toMatch(/^PO-\d{6}$/);
    // Now on order: the suggestion drops by 20.
    const after = (await poSuggestions(manager, NORTH))
      .flatMap((g) => g.lines)
      .find((l) => l.skuId === sku('pencils-hb'));
    expect(after!.suggestedQty).toBe(line!.suggestedQty - 20);

    await expect(receivePurchaseOrder(manager, { poId: po.id, lines: [] })).rejects.toThrow();
    await sendPurchaseOrder(manager, po.id, { expectedOn: today() });
    const d0 = await purchaseOrderDetail(manager, po.id);
    expect(d0.status).toBe('sent');
    expect(d0.supplierGstin).toBe('29ABCDE1234F1Z5');
    const itemId = d0.items[0]!.id;
    const before = await level('pencils-hb');
    await expect(
      receivePurchaseOrder(manager, { poId: po.id, lines: [{ itemId, quantity: 21 }] }),
    ).rejects.toThrow(/still due/);
    const r1 = await receivePurchaseOrder(manager, {
      poId: po.id,
      invoiceNo: 'INV-1',
      lines: [{ itemId, quantity: 12 }],
    });
    expect(r1.status).toBe('partly_received');
    expect((await level('pencils-hb')).onHand).toBe(before.onHand + 12);
    const [mv] = (await db.execute(sql`
      select count(*)::int as n from inventory_movements where ref_type = 'receipt' and ref_id = ${r1.receiptId}`)) as unknown as {
      n: number;
    }[];
    expect(Number(mv!.n)).toBe(1);
    // Close the rest short.
    expect((await closePurchaseOrder(manager, po.id)).status).toBe('received');
    const d1 = await purchaseOrderDetail(manager, po.id);
    expect(d1.receipts).toHaveLength(1);
    expect(d1.items[0]!.receivedQty).toBe(12);

    const perf = await supplierPerformance(manager, { locationId: NORTH });
    const mine = perf.find((p) => p.supplierName === `Supplier ${run}`)!;
    expect(mine.orders).toBe(1);
    expect(mine.fillBp).toBe(6000);
    expect(mine.onTimeBp).toBe(10000);
    await setReorderLevel(manager, {
      locationId: NORTH,
      skuId: sku('pencils-hb'),
      reorderLevel: 0,
    });
  });
});

describe('write-offs (D-179)', () => {
  it('staff ask, a manager approves; the ledger and the monthly report follow', async () => {
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const before = await level('crayons-24');
    const asked = await requestWriteOff(staff, {
      locationId: NORTH,
      skuId: sku('crayons-24'),
      quantity: 2,
      reason: 'damaged',
      note: 'box crushed',
    });
    expect(asked.status).toBe('pending');
    expect((await level('crayons-24')).onHand).toBe(before.onHand);
    await expect(decideWriteOff(staff, asked.id, { approve: true })).rejects.toThrow();
    await decideWriteOff(manager, asked.id, { approve: true });
    expect((await level('crayons-24')).onHand).toBe(before.onHand - 2);
    // A manager's own write-off is approved at once; too many units is refused.
    const own = await requestWriteOff(manager, {
      locationId: NORTH,
      skuId: sku('crayons-24'),
      quantity: 1,
      reason: 'lost',
    });
    expect(own.status).toBe('approved');
    await expect(
      requestWriteOff(manager, {
        locationId: NORTH,
        skuId: sku('crayons-24'),
        quantity: 10_000,
        reason: 'lost',
      }),
    ).rejects.toThrow(/free stock/);
    const list = await listWriteOffs(staff, NORTH);
    expect(list.find((w) => w.id === asked.id)!.status).toBe('approved');
    const rep = await writeOffReport(manager, { month: today().slice(0, 7), locationId: NORTH });
    expect(rep.byReason.find((r) => r.reason === 'damaged')!.units).toBeGreaterThanOrEqual(2);
    expect(rep.totalUnits).toBeGreaterThanOrEqual(3);
  });
});

describe('bulk quotes (D-180)', () => {
  it('quote → accept → on-account order within the credit limit → payment', async () => {
    const admin = await actor('admin@gurukulam.test');
    const school = await customer('Green Valley School');
    const q = await requestBulkQuote(db, school.id, {
      institutionName: 'Green Valley School',
      gstin: '29AAAPL1234C1Z5',
      contactName: 'Office',
      phone: '9876543210',
      locationId: NORTH,
      lines: [{ skuId: sku('pencils-hb'), quantity: 10 }],
    });
    expect(q.quoteNo).toMatch(/^BQ-/);
    const view = await adminBulkQuote(admin, q.id);
    expect(view.status).toBe('requested');
    expect(view.lines[0]!.free).toBeGreaterThan(0);
    await expect(
      quoteBulk(admin, {
        quoteId: q.id,
        locationId: NORTH,
        validUntil: today(),
        onAccount: true,
        lines: [{ itemId: view.lines[0]!.id, quantity: 10, unitPricePaise: 800 }],
      }),
    ).rejects.toThrow(/credit account/);
    await saveInstitutionAccount(admin, {
      userId: school.id,
      name: 'Green Valley School',
      gstin: '29AAAPL1234C1Z5',
      creditLimitPaise: 5000,
      creditDays: 30,
    });
    const priced = await quoteBulk(admin, {
      quoteId: q.id,
      locationId: NORTH,
      validUntil: today(),
      onAccount: true,
      lines: [{ itemId: view.lines[0]!.id, quantity: 10, unitPricePaise: 800 }],
    });
    expect(priced.totals!.totalPaise).toBe(8000);
    const [notice] = (await db.execute(sql`
      select count(*)::int as n from notifications where user_id = ${school.id} and template_key = 'bulk.quoted'`)) as unknown as {
      n: number;
    }[];
    expect(Number(notice!.n)).toBeGreaterThan(0);
    // Over the credit limit (₹50 < ₹80).
    await expect(acceptBulkQuote(deps, school.fx, q.id)).rejects.toThrow(/credit/);
    await saveInstitutionAccount(admin, {
      userId: school.id,
      name: 'Green Valley School',
      gstin: '29AAAPL1234C1Z5',
      creditLimitPaise: 100_000,
      creditDays: 30,
    });
    const before = await level('pencils-hb');
    const acc = await acceptBulkQuote(deps, school.fx, q.id);
    expect(acc.totalPaise).toBe(8000);
    expect(acc.onAccount).toBe(true);
    expect((await level('pencils-hb')).reserved).toBe(before.reserved + 10);
    const [o] = (await db.execute(sql`
      select payment_mode::text as m, total_paise from orders where id = ${acc.orderId}`)) as unknown as {
      m: string;
      total_paise: number;
    }[];
    expect(o!.m).toBe('on_account');
    expect((await institutionAccount(db, school.id))!.outstandingPaise).toBe(8000);
    expect((await myBulkQuote(db, school.id, q.id)).status).toBe('accepted');
    await expect(acceptBulkQuote(deps, school.fx, q.id)).rejects.toThrow();
    // The invoice names the buyer's GSTIN once the order is packed and invoiced; the GST
    // return lists it under B2B.
    const [sh] = (await db.execute(
      sql`select id from shipments where order_id = ${acc.orderId}`,
    )) as unknown as {
      id: string;
    }[];
    const [inv] = (await db.execute(
      sql`select 1 from invoices where shipment_id = ${sh!.id}`,
    )) as unknown as unknown[];
    expect(inv).toBeTruthy();
    {
      const doc = await invoiceDocument(db, school.id, sh!.id);
      expect(doc.buyer.gstin).toBe('29AAAPL1234C1Z5');
      const gst = await gstReturn(admin, { month: today().slice(0, 7) });
      expect(gst.b2b.some((r) => r.receiverGstin === '29AAAPL1234C1Z5')).toBe(true);
    }
    const paid = await recordBulkPayment(admin, {
      quoteId: q.id,
      amountPaise: 8000,
      method: 'bank_transfer',
      reference: 'UTR123',
    });
    expect(paid.duePaise).toBe(0);
    expect((await institutionAccount(db, school.id))!.outstandingPaise).toBe(0);
    await expect(
      recordBulkPayment(admin, {
        quoteId: q.id,
        amountPaise: 1,
        method: 'cheque',
        reference: 'CHQ1',
      }),
    ).rejects.toThrow();
  });
});

describe('wishlists (D-181)', () => {
  it('saves per child, shares a link without personal details, nudges once per offer', async () => {
    const parent = await customer('Asha Rao');
    const [child] = (await db.execute(sql`
      insert into student_profiles (user_id, name, grade) values (${parent.id}, 'Meera Rao', 5) returning id`)) as unknown as {
      id: string;
    }[];
    const pencils = await productOf('pencils-hb');
    await addToWishlist(db, parent.id, { productId: pencils, childId: child!.id });
    await addToWishlist(db, parent.id, { productId: pencils, childId: child!.id });
    await addToWishlist(db, parent.id, { productId: pencils });
    const other = await customer('Someone Else');
    await expect(
      addToWishlist(db, other.id, { productId: pencils, childId: child!.id }),
    ).rejects.toThrow();
    const lists = await myWishlist(db, parent.id);
    expect(lists).toHaveLength(2);
    expect(lists.find((g) => g.childId === child!.id)!.items).toHaveLength(1);
    const { code } = await shareWishlist(db, parent.id, child!.id);
    expect((await shareWishlist(db, parent.id, child!.id)).code).toBe(code);
    const shared = await openSharedWishlist(db, code);
    expect(shared).toMatchObject({ ownerName: 'Asha', childName: 'Meera' });
    expect(shared!.items.map((i) => i.id)).toEqual([pencils]);
    expect(JSON.stringify(shared)).not.toContain(parent.phone);
    expect(await openSharedWishlist(db, 'nosuchcode')).toBeNull();

    // An offer on the product: one nudge, then none for the same campaign.
    const catalog = await actor('catalog@gurukulam.test');
    const { id: camp } = await saveCampaign(catalog, {
      name: `Wish ${run}`,
      priority: 1,
      stackableWithCoupons: true,
      combinable: false,
      active: true,
      tiers: [
        {
          startsAt: new Date(Date.now() - 3_600_000),
          endsAt: new Date(Date.now() + 2 * 86_400_000),
          discountType: 'percent',
          value: 1000,
          label: '10% off',
        },
      ],
      scopes: [{ scope: 'sku', refId: sku('pencils-hb') }],
    });
    try {
      const r1 = await runWishlistOffers(db);
      expect(r1.users).toBeGreaterThanOrEqual(1);
      const count = async () => {
        const [n] = (await db.execute(sql`
          select count(*)::int as n from notifications where user_id = ${parent.id} and template_key = 'wishlist.offer'`)) as unknown as {
          n: number;
        }[];
        return Number(n!.n);
      };
      const first = await count();
      await db.execute(
        sql`update wishlist_items set nudged_at = now() - interval '5 days' where user_id = ${parent.id}`,
      );
      await runWishlistOffers(db);
      expect(await count()).toBe(first);
      const [w] = (await db.execute(sql`
        select count(*)::int as n from wishlist_items where user_id = ${parent.id} and nudged_campaign_id is not null`)) as unknown as {
        n: number;
      }[];
      expect(Number(w!.n)).toBe(2);
    } finally {
      await setCampaignActive(catalog, camp!, false);
    }
  });
});

describe('reviews (D-182)', () => {
  it('only buyers who received it review; moderation sets the product rating', async () => {
    const staff = await actor('staff.gk-blr-n@gurukulam.test');
    const admin = await actor('admin@gurukulam.test');
    const buyer = await customer('Ravi Kumar');
    const crayons = await productOf('crayons-24');
    expect((await reviewEligibility(db, buyer.id, crayons)).reason).toBe('not_received');
    await expect(submitReview(db, buyer.id, { productId: crayons, rating: 5 })).rejects.toThrow(
      /received/,
    );
    // A counter sale to this customer is a delivered order.
    await counterSale(
      deps,
      { kind: 'user', user: staff.actor },
      {
        locationId: NORTH,
        lines: [{ skuId: sku('crayons-24'), quantity: 1 }],
        payment: { method: 'cash' },
        customer: { phone: buyer.phone },
        idempotencyKey: randomUUID().replace(/-/g, ''),
      },
    );
    expect((await reviewEligibility(db, buyer.id, crayons)).canReview).toBe(true);
    const [p0] = (await db.execute(
      sql`select rating_count, rating_sum from products where id = ${crayons}`,
    )) as unknown as {
      rating_count: number;
      rating_sum: number;
    }[];
    await expect(
      submitReview(db, buyer.id, { productId: crayons, rating: 4, body: 'see www.spam.example' }),
    ).rejects.toThrow(/links/);
    const r = await submitReview(db, buyer.id, {
      productId: crayons,
      rating: 4,
      title: 'Bright colours',
      body: 'My son loves these crayons.',
    });
    expect((await productReviews(db, crayons)).items.find((i) => i.id === r.id)).toBeUndefined();
    await expect(moderateReview(staff, { reviewId: r.id, decision: 'approve' })).rejects.toThrow();
    await moderateReview(admin, { reviewId: r.id, decision: 'approve' });
    const list = await productReviews(db, crayons);
    expect(list.items.find((i) => i.id === r.id)).toMatchObject({
      rating: 4,
      authorName: 'Ravi K.',
    });
    const [p1] = (await db.execute(
      sql`select rating_count, rating_sum from products where id = ${crayons}`,
    )) as unknown as {
      rating_count: number;
      rating_sum: number;
    }[];
    expect(p1!.rating_count - p0!.rating_count).toBe(1);
    expect(p1!.rating_sum - p0!.rating_sum).toBe(4);
    // Editing sends it back to moderation and takes it out of the rating.
    await submitReview(db, buyer.id, {
      productId: crayons,
      rating: 2,
      body: 'They broke quickly, sadly.',
    });
    const [p2] = (await db.execute(
      sql`select rating_count from products where id = ${crayons}`,
    )) as unknown as {
      rating_count: number;
    }[];
    expect(p2!.rating_count).toBe(p0!.rating_count);
    await expect(moderateReview(admin, { reviewId: r.id, decision: 'reject' })).rejects.toThrow(
      /reason/,
    );
    await moderateReview(admin, { reviewId: r.id, decision: 'reject', reason: 'Off topic' });
    expect((await reviewEligibility(db, buyer.id, crayons)).mine).toMatchObject({
      status: 'rejected',
      rejectReason: 'Off topic',
    });
  });
});
