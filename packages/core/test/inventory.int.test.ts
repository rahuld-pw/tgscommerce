import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, schema, sql } from '@gk/db';
import { testDatabaseUrl } from '@gk/db/testing';
import {
  addCountItem,
  adjustStock,
  approveTransfer,
  assembleKits,
  cancelTransfer,
  countDetail,
  decideCount,
  DomainError,
  dispatchTransfer,
  expandKitLines,
  expireReservations,
  kitBuildOptions,
  listMovements,
  locationStock,
  receiveStock,
  receiveTransfer,
  reconcileInventory,
  recordCounts,
  releaseReservations,
  reorderReport,
  requestTransfer,
  reserveStock,
  setReorderLevel,
  startCount,
  submitCount,
  transferDetail,
} from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import type { AdminContext } from '../src';

let admin: AdminContext;
let mgrNorth: AdminContext;
let staffNorth: AdminContext;
let mgrSouth: AdminContext;
let staffSouth: AdminContext;
let staffMys: AdminContext;

const NORTH = loc('store-blr-north');
const SOUTH = loc('store-blr-south');
const MYS = loc('store-mys');
const CWH = loc('cwh-blr');

async function level(skuKey: string, locationId: string) {
  const [l] = await db
    .select()
    .from(schema.inventoryLevels)
    .where(
      sql`${schema.inventoryLevels.skuId} = ${sku(skuKey)} and ${schema.inventoryLevels.locationId} = ${locationId}`,
    );
  return { onHand: l?.onHand ?? 0, reserved: l?.reserved ?? 0, inTransitIn: l?.inTransitIn ?? 0 };
}

async function rejects(p: Promise<unknown>, code: string) {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e, `expected ${code}`).toBeInstanceOf(DomainError);
  expect((e as DomainError).code).toBe(code);
  return e as DomainError;
}

beforeAll(async () => {
  admin = await actor('admin@gurukulam.test');
  mgrNorth = await actor('manager.gk-blr-n@gurukulam.test');
  staffNorth = await actor('staff.gk-blr-n@gurukulam.test');
  mgrSouth = await actor('manager.gk-blr-s@gurukulam.test');
  staffSouth = await actor('staff.gk-blr-s@gurukulam.test');
  staffMys = await actor('staff.gk-mys@gurukulam.test');
});

afterAll(async () => {
  await handle.close();
});

describe('receive, adjust, damage', () => {
  it('receives stock with a ledger row, audit row and weighted-average cost', async () => {
    await setStock('eraser', { 'store-blr-north': 10 });
    await db.execute(
      sql`delete from sku_location_costs where sku_id = ${sku('eraser')} and location_id = ${NORTH}`,
    );
    await db.execute(sql`insert into sku_location_costs (sku_id, location_id, avg_cost_paise)
      values (${sku('eraser')}, ${NORTH}, 500)`);
    const res = await receiveStock(mgrNorth, {
      locationId: NORTH,
      supplierName: 'Acme Stationers',
      invoiceNo: 'INV-1',
      lines: [{ skuCode: 'ERASER', quantity: 10, unitCostPaise: 700 }],
    });
    expect((await level('eraser', NORTH)).onHand).toBe(20);
    const [cost] = (await db.execute(sql`select avg_cost_paise from sku_location_costs
      where sku_id = ${sku('eraser')} and location_id = ${NORTH}`)) as unknown as {
      avg_cost_paise: number;
    }[];
    expect(cost!.avg_cost_paise).toBe(600);
    const [mv] = (await db.execute(sql`select type, qty_on_hand_delta from inventory_movements
      where ref_type = 'receipt' and ref_id = ${res.receiptId}`)) as unknown as {
      type: string;
      qty_on_hand_delta: number;
    }[];
    expect(mv).toEqual({ type: 'receipt', qty_on_hand_delta: 10 });
    const [audit] = (await db.execute(sql`select action from audit_logs
      where entity_id = ${res.receiptId}`)) as unknown as { action: string }[];
    expect(audit!.action).toBe('inventory.receive');
  });

  it('lists every bad SKU code and refuses virtual kits', async () => {
    const e = await rejects(
      receiveStock(mgrNorth, {
        locationId: NORTH,
        supplierName: 'Acme',
        lines: [
          { skuCode: 'NOPE-1', quantity: 1, unitCostPaise: 0 },
          { skuCode: 'KIT-BLR-NORTH-1', quantity: 1, unitCostPaise: 0 },
        ],
      }),
      'invalid',
    );
    expect(e.message).toContain('NOPE-1');
    expect(e.message).toContain('virtual kits');
  });

  it('only managers (of that store) and admins adjust', async () => {
    const input = {
      locationId: NORTH,
      skuId: sku('eraser'),
      kind: 'adjustment' as const,
      delta: -1,
      reason: 'miscount',
    };
    await rejects(adjustStock(staffNorth, input), 'forbidden');
    await rejects(adjustStock(mgrSouth, input), 'forbidden');
    const before = (await level('eraser', NORTH)).onHand;
    await adjustStock(mgrNorth, input);
    await adjustStock(admin, { ...input, delta: 2 });
    expect((await level('eraser', NORTH)).onHand).toBe(before + 1);
  });

  it('cannot remove more than is on hand or eat into reserved stock', async () => {
    await setStock('pencils-hb', { 'store-blr-north': 3 });
    const session = randomUUID();
    await db.transaction((tx) =>
      reserveStock(tx, {
        checkoutSessionId: session,
        lines: [{ skuId: sku('pencils-hb'), locationId: NORTH, quantity: 2 }],
        expiresAt: new Date(Date.now() + 60_000),
        actor: { actorType: 'system' },
      }),
    );
    const e = await rejects(
      adjustStock(mgrNorth, {
        locationId: NORTH,
        skuId: sku('pencils-hb'),
        kind: 'damage',
        delta: -2,
        reason: 'water damage',
      }),
      'insufficient_stock',
    );
    expect(e.message).toContain('PENCILS-HB');
    await adjustStock(mgrNorth, {
      locationId: NORTH,
      skuId: sku('pencils-hb'),
      kind: 'damage',
      delta: -1,
      reason: 'water damage',
    });
    expect(await level('pencils-hb', NORTH)).toMatchObject({ onHand: 2, reserved: 2 });
    await db.transaction((tx) => releaseReservations(tx, session, { actorType: 'system' }));
    expect((await level('pencils-hb', NORTH)).reserved).toBe(0);
  });

  it('reorder level drives the low-stock report', async () => {
    await setStock('eraser', { 'store-blr-north': 4 });
    await setReorderLevel(mgrNorth, { locationId: NORTH, skuId: sku('eraser'), reorderLevel: 5 });
    const rows = await reorderReport(staffNorth, { locationId: NORTH });
    const row = rows.find((r) => r.skuCode === 'ERASER');
    expect(row).toMatchObject({ available: 4, reorderLevel: 5, suggestedQty: 6 });
    await rejects(reorderReport(staffNorth), 'forbidden');
    await rejects(reorderReport(staffNorth, { locationId: SOUTH }), 'forbidden');
    expect((await reorderReport(admin)).some((r) => r.locationId === NORTH)).toBe(true);
  });
});

describe('transfers', () => {
  it('request → approve (reserves) → partial dispatch → receive with discrepancy note', async () => {
    await setStock('ruler-30', { 'cwh-blr': 100, 'store-blr-north': 0 });
    await setStock('eraser', { 'cwh-blr': 50, 'store-blr-north': 0 });
    const { id, status, transferNo } = await requestTransfer(mgrNorth, {
      fromLocationId: CWH,
      toLocationId: NORTH,
      lines: [
        { skuCode: 'RULER-30', quantity: 20 },
        { skuCode: 'eraser', quantity: 10 },
      ],
    });
    expect(status).toBe('requested');
    expect(transferNo).toMatch(/^TR-\d{6}$/);
    await rejects(approveTransfer(mgrNorth, id), 'forbidden');

    await approveTransfer(admin, id);
    expect(await level('ruler-30', CWH)).toMatchObject({ onHand: 100, reserved: 20 });
    await rejects(approveTransfer(admin, id), 'conflict');

    const detail = await transferDetail(admin, id);
    const ruler = detail.items.find((i) => i.skuCode === 'RULER-30')!;
    const eraser = detail.items.find((i) => i.skuCode === 'ERASER')!;
    await rejects(
      dispatchTransfer(staffNorth, { transferId: id, lines: [{ itemId: ruler.id, quantity: 1 }] }),
      'forbidden',
    );
    await rejects(
      dispatchTransfer(admin, {
        transferId: id,
        lines: [
          { itemId: ruler.id, quantity: 21 },
          { itemId: eraser.id, quantity: 10 },
        ],
      }),
      'invalid',
    );
    await dispatchTransfer(admin, {
      transferId: id,
      lines: [
        { itemId: ruler.id, quantity: 18 },
        { itemId: eraser.id, quantity: 10 },
      ],
    });
    expect(await level('ruler-30', CWH)).toMatchObject({ onHand: 82, reserved: 0 });
    expect(await level('ruler-30', NORTH)).toMatchObject({ onHand: 0, inTransitIn: 18 });

    const lines = [
      { itemId: ruler.id, quantity: 17 },
      { itemId: eraser.id, quantity: 10 },
    ];
    await rejects(receiveTransfer(mgrSouth, { transferId: id, lines }), 'forbidden');
    const noNote = await rejects(receiveTransfer(staffNorth, { transferId: id, lines }), 'invalid');
    expect(noNote.message).toContain('note is required');
    const res = await receiveTransfer(staffNorth, {
      transferId: id,
      lines: [{ ...lines[0]!, note: 'one ruler broken in transit' }, lines[1]!],
    });
    expect(res.discrepancies).toBe(1);
    expect(await level('ruler-30', NORTH)).toMatchObject({ onHand: 17, inTransitIn: 0 });
    expect(await level('eraser', NORTH)).toMatchObject({ onHand: 10, inTransitIn: 0 });
    const after = await transferDetail(staffNorth, id);
    expect(after.transfer.status).toBe('received');
    expect(after.items.find((i) => i.skuCode === 'RULER-30')!.discrepancyNote).toContain('broken');
  });

  it('a source manager’s request is approved at once; cancelling releases the hold', async () => {
    await setStock('eraser', { 'store-blr-north': 6, 'store-blr-south': 0 });
    const { id, status } = await requestTransfer(mgrNorth, {
      fromLocationId: NORTH,
      toLocationId: SOUTH,
      lines: [{ skuCode: 'ERASER', quantity: 5 }],
    });
    expect(status).toBe('approved');
    expect((await level('eraser', NORTH)).reserved).toBe(5);
    await rejects(
      requestTransfer(mgrNorth, {
        fromLocationId: NORTH,
        toLocationId: SOUTH,
        lines: [{ skuCode: 'ERASER', quantity: 2 }],
      }),
      'insufficient_stock',
    );
    await rejects(
      cancelTransfer(staffNorth, { transferId: id, reason: 'not needed' }),
      'forbidden',
    );
    await cancelTransfer(mgrSouth, { transferId: id, reason: 'not needed' });
    expect((await level('eraser', NORTH)).reserved).toBe(0);
    await rejects(cancelTransfer(admin, { transferId: id, reason: 'again' }), 'conflict');
  });

  it('store users cannot see transfers between other locations (RLS)', async () => {
    await setStock('eraser', { 'cwh-blr': 10 });
    const { id } = await requestTransfer(admin, {
      fromLocationId: CWH,
      toLocationId: MYS,
      lines: [{ skuCode: 'ERASER', quantity: 1 }],
    });
    await rejects(transferDetail(staffNorth, id), 'not_found');
    expect((await transferDetail(staffMys, id)).can.receive).toBe(false);
    await cancelTransfer(admin, { transferId: id, reason: 'test' });
  });
});

describe('stock counts', () => {
  it('snapshot → count → submit → manager approves; variance is relative to the snapshot', async () => {
    await setStock('notebook-ruled-172', { 'store-blr-south': 10 });
    const [cat] = (await db.execute(
      sql`select id from categories where slug = 'notebooks'`,
    )) as unknown as { id: string }[];
    const { id } = await startCount(staffSouth, { locationId: SOUTH, categoryId: cat!.id });
    const d = await countDetail(staffSouth, id);
    const line = d.items.find((i) => i.skuCode === 'NOTEBOOK-RULED-172')!;
    expect(line.systemQty).toBe(10);
    expect(d.items.every((i) => i.skuCode.startsWith('NOTEBOOK'))).toBe(true);
    await rejects(addCountItem(staffSouth, { countId: id, skuCode: line.skuCode }), 'conflict');

    await recordCounts(staffSouth, { countId: id, lines: [{ itemId: line.id, countedQty: 8 }] });
    // Stock moves while the count is open (e.g. a sale): −1.
    await adjustStock(mgrSouth, {
      locationId: SOUTH,
      skuId: sku('notebook-ruled-172'),
      kind: 'adjustment',
      delta: -1,
      reason: 'sold at counter',
    });
    await rejects(submitCount(staffNorth, id), 'forbidden');
    await submitCount(staffSouth, id);
    await rejects(
      recordCounts(staffSouth, { countId: id, lines: [{ itemId: line.id, countedQty: 9 }] }),
      'conflict',
    );
    await rejects(decideCount(staffSouth, { countId: id, approve: true }), 'forbidden');
    const res = await decideCount(mgrSouth, { countId: id, approve: true });
    expect(res.adjusted).toBe(1);
    // 9 now − 2 variance (8 counted vs 10 expected) = 7.
    expect((await level('notebook-ruled-172', SOUTH)).onHand).toBe(7);
    const mv = await listMovements(staffSouth, {
      locationId: SOUTH,
      skuId: sku('notebook-ruled-172'),
      limit: 1,
    });
    expect(mv.rows[0]).toMatchObject({ type: 'adjustment', refType: 'count', onHandDelta: -2 });
  });

  it('a rejected count changes nothing', async () => {
    await setStock('eraser', { 'store-blr-south': 4 });
    const { id } = await startCount(staffSouth, { locationId: SOUTH });
    const d = await countDetail(staffSouth, id);
    const line = d.items.find((i) => i.skuCode === 'ERASER')!;
    await recordCounts(staffSouth, { countId: id, lines: [{ itemId: line.id, countedQty: 0 }] });
    await submitCount(staffSouth, id);
    await decideCount(mgrSouth, { countId: id, approve: false, reason: 'recount please' });
    expect((await level('eraser', SOUTH)).onHand).toBe(4);
  });
});

describe('pre-assembled kits', () => {
  it('assembles from components and disassembles back', async () => {
    const before = await level('kit-mys-8', MYS);
    await setStock('atlas', { 'store-mys': 3 });
    await setStock('notebook-ruled-172', { 'store-mys': 40 });
    const opts = (await kitBuildOptions(staffMys, MYS)).find((k) => k.skuCode === 'KIT-MYS-8')!;
    expect(opts.buildable).toBeLessThanOrEqual(3);
    const n = Math.min(opts.buildable, 2);
    expect(n).toBeGreaterThan(0);
    await assembleKits(staffMys, { locationId: MYS, kitSkuId: sku('kit-mys-8'), quantity: n });
    expect((await level('kit-mys-8', MYS)).onHand).toBe(before.onHand + n);
    expect((await level('atlas', MYS)).onHand).toBe(3 - n);
    expect((await level('notebook-ruled-172', MYS)).onHand).toBe(40 - 8 * n);
    await assembleKits(staffMys, { locationId: MYS, kitSkuId: sku('kit-mys-8'), quantity: -1 });
    expect((await level('atlas', MYS)).onHand).toBe(4 - n);
  });

  it('refuses virtual kits, other stores and too few components (nothing changes)', async () => {
    await rejects(
      assembleKits(staffMys, { locationId: MYS, kitSkuId: sku('kit-blr-south-5'), quantity: 1 }),
      'invalid',
    );
    await rejects(
      assembleKits(staffNorth, { locationId: MYS, kitSkuId: sku('kit-mys-8'), quantity: 1 }),
      'forbidden',
    );
    await setStock('atlas', { 'store-mys': 0 });
    const nb = await level('notebook-ruled-172', MYS);
    await rejects(
      assembleKits(staffMys, { locationId: MYS, kitSkuId: sku('kit-mys-8'), quantity: 1 }),
      'insufficient_stock',
    );
    expect(await level('notebook-ruled-172', MYS)).toEqual(nb);
  });
});

describe('reservations', () => {
  it('expands virtual kits into selected components', async () => {
    const lines = await expandKitLines(db, [
      {
        skuId: sku('kit-blr-south-5'),
        locationId: SOUTH,
        quantity: 2,
        deselectedComponentSkuIds: [sku('atlas')],
      },
      { skuId: sku('notebook-ruled-172'), locationId: SOUTH, quantity: 1 },
    ]);
    expect(lines.find((l) => l.skuId === sku('atlas'))).toBeUndefined();
    expect(lines.find((l) => l.skuId === sku('notebook-ruled-172'))!.quantity).toBe(13);
  });

  it('expiry releases unpaid holds and keeps paid ones', async () => {
    await setStock('geometry-box', { 'store-blr-north': 5 });
    const [user] = (await db.execute(
      sql`select id from profiles where phone = '+919900000001'`,
    )) as unknown as { id: string }[];
    const [cart] = await db.insert(schema.carts).values({ userId: user!.id }).returning();
    const past = new Date(Date.now() - 60_000);
    const mkSession = async (status: 'payment_pending' | 'paid') => {
      const [s] = await db
        .insert(schema.checkoutSessions)
        .values({
          cartId: cart!.id,
          userId: user!.id,
          status,
          pricingSnapshot: {},
          allocationPlan: {},
          totalPaise: 100,
          expiresAt: past,
          idempotencyKey: randomUUID(),
        })
        .returning();
      await db.transaction((tx) =>
        reserveStock(tx, {
          checkoutSessionId: s!.id,
          lines: [{ skuId: sku('geometry-box'), locationId: NORTH, quantity: 2 }],
          expiresAt: past,
          actor: { actorType: 'user', actorId: user!.id },
        }),
      );
      return s!.id;
    };
    const pending = await mkSession('payment_pending');
    const paid = await mkSession('paid');
    expect((await level('geometry-box', NORTH)).reserved).toBe(4);

    const res = await expireReservations(db);
    expect(res.expired).toBeGreaterThanOrEqual(1);
    expect((await level('geometry-box', NORTH)).reserved).toBe(2);
    const st = (await db.execute(sql`select id, status from checkout_sessions
      where id in (${pending}, ${paid})`)) as unknown as { id: string; status: string }[];
    expect(st.find((s) => s.id === pending)!.status).toBe('expired');
    expect(st.find((s) => s.id === paid)!.status).toBe('paid');
    // Idempotent.
    expect((await expireReservations(db)).expired).toBe(0);
    await db.transaction((tx) => releaseReservations(tx, paid, { actorType: 'system' }));
    expect((await level('geometry-box', NORTH)).reserved).toBe(0);
  });

  it('never oversells under concurrency', async () => {
    const STOCK = 5;
    const BUYERS = 20;
    await setStock('ruler-30', { 'store-blr-south': STOCK });
    const pool = createDb(testDatabaseUrl('core'), { max: BUYERS });
    try {
      const results = await Promise.allSettled(
        Array.from({ length: BUYERS }, () =>
          pool.db.transaction((tx) =>
            reserveStock(tx, {
              checkoutSessionId: randomUUID(),
              lines: [{ skuId: sku('ruler-30'), locationId: SOUTH, quantity: 1 }],
              expiresAt: new Date(Date.now() + 600_000),
              actor: { actorType: 'system' },
            }),
          ),
        ),
      );
      const ok = results.filter((r) => r.status === 'fulfilled').length;
      expect(ok).toBe(STOCK);
      for (const r of results) {
        if (r.status === 'rejected')
          expect((r.reason as DomainError).code).toBe('insufficient_stock');
      }
      expect(await level('ruler-30', SOUTH)).toMatchObject({ onHand: STOCK, reserved: STOCK });

      // Opposite line orders in parallel must not deadlock (rows are locked in a fixed order).
      await setStock('eraser', { 'store-blr-south': 100 });
      await setStock('pencils-hb', { 'store-blr-south': 100 });
      const a = { skuId: sku('eraser'), locationId: SOUTH, quantity: 1 };
      const b = { skuId: sku('pencils-hb'), locationId: SOUTH, quantity: 1 };
      const both = await Promise.allSettled(
        Array.from({ length: BUYERS }, (_, i) =>
          pool.db.transaction((tx) =>
            reserveStock(tx, {
              checkoutSessionId: randomUUID(),
              lines: i % 2 ? [a, b] : [b, a],
              expiresAt: new Date(Date.now() + 600_000),
              actor: { actorType: 'system' },
            }),
          ),
        ),
      );
      expect(both.every((r) => r.status === 'fulfilled')).toBe(true);
      expect((await level('eraser', SOUTH)).reserved).toBe(BUYERS);
    } finally {
      await pool.close();
    }
    // Clean up the holds so later checks start from zero reserved.
    await expireReservations(db, { now: new Date(Date.now() + 3_600_000) });
    expect((await level('ruler-30', SOUTH)).reserved).toBe(0);
  });
});

describe('reads and reconciliation', () => {
  it('store users only read their own location', async () => {
    await rejects(locationStock(staffNorth, SOUTH), 'forbidden');
    const north = await locationStock(staffNorth, NORTH, { q: 'eraser' });
    expect(north.rows.some((r) => r.skuCode === 'ERASER')).toBe(true);
    await rejects(listMovements(staffNorth), 'forbidden');
    const mv = await listMovements(staffNorth, { locationId: NORTH, limit: 20 });
    expect(mv.rows.every((r) => r.locationId === NORTH)).toBe(true);
  });

  it('levels reconcile with the ledger and in-transit with transfers', async () => {
    expect(await reconcileInventory(db)).toEqual({ ledgerMismatches: 0, inTransitMismatches: 0 });
  });
});
