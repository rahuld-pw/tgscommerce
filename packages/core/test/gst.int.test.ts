import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from '@gk/db';
import { gstCsv, gstReturn, istParts, placeOfSupply } from '../src';
import { actor, db, handle, loc, setStock, sku } from './helpers';
import { placePaidOrder } from './order-helper';

const NOW = new Date();
// Invoices are stamped when the order is placed, so the current IST month.
const MONTH = istParts(NOW).date.slice(0, 7);
const order = async (...a: Parameters<typeof placePaidOrder>) =>
  (await placePaidOrder(...a)).orderId;

beforeAll(async () => {
  await setStock('pens-blue', { 'store-blr-north': 20, 'cwh-blr': 20 });
});
afterAll(() => handle.close());

describe('GST state codes (D-163)', () => {
  it('maps state names to GSTR-1 places of supply', () => {
    expect(placeOfSupply('Karnataka')).toBe('29-Karnataka');
    expect(placeOfSupply('Orissa')).toBe('21-Odisha');
    expect(placeOfSupply('Tamil Nadu')).toBe('33-Tamil Nadu');
    expect(placeOfSupply('27-Maharashtra')).toBe('27-Maharashtra');
    expect(placeOfSupply('Atlantis')).toBeNull();
  });
});

describe('GST returns export (D-163)', () => {
  it('splits intra- and inter-state sales and the HSN summary adds up', async () => {
    // A pickup in Bengaluru (intra-state) and a delivery to Mumbai (inter-state).
    await order('Karnataka', '560094', {
      skuId: sku('pens-blue'),
      quantity: 2,
      fulfilment: 'pickup',
      pickupLocationId: loc('store-blr-north'),
    });
    const mumbai = await order('Maharashtra', '400001', {
      skuId: sku('pens-blue'),
      quantity: 3,
      fulfilment: 'delivery',
    });
    const admin = await actor('admin@gurukulam.test');
    const r = await gstReturn(admin, { month: MONTH });
    expect(r.sellerState).toBe('29-Karnataka');
    expect(r.totals.invoices).toBeGreaterThanOrEqual(2);

    const ka = r.b2cs.filter((x) => x.placeOfSupply === '29-Karnataka');
    const mh = r.b2cs.filter((x) => x.placeOfSupply === '27-Maharashtra');
    expect(ka.length).toBeGreaterThan(0);
    expect(mh.length).toBeGreaterThan(0);
    expect(ka.every((x) => !x.interState && x.igstPaise === 0)).toBe(true);
    expect(ka.some((x) => x.cgstPaise > 0 && x.sgstPaise > 0)).toBe(true);
    expect(mh.every((x) => x.interState && x.cgstPaise === 0)).toBe(true);
    expect(mh.some((x) => x.igstPaise > 0)).toBe(true);

    // B2B + B2CS + B2CL and the HSN summary report the same taxable value and tax.
    const sum = (rows: { taxablePaise: number; igstPaise: number; cgstPaise: number }[]) =>
      rows.reduce((a, x) => a + x.taxablePaise + x.igstPaise + x.cgstPaise, 0);
    expect(sum(r.hsn)).toBe(sum([...r.b2b, ...r.b2cs, ...r.b2cl]));
    expect(r.hsn.some((h) => h.uqc === 'NOS' && h.quantity >= 5)).toBe(true);
    expect(r.docs.reduce((a, d) => a + d.total, 0)).toBeGreaterThanOrEqual(2);

    // CSVs use the GST offline tool's headers.
    expect(gstCsv(r, 'b2cs').split(/\r?\n/)[0]).toBe(
      'Type,Place Of Supply,Rate,Applicable % of Tax Rate,Taxable Value,Cess Amount,E-Commerce GSTIN',
    );
    expect(gstCsv(r, 'b2cs')).toContain('OE,27-Maharashtra,');
    expect(gstCsv(r, 'hsn').split(/\r?\n/)[0]).toContain('HSN,Description,UQC,Total Quantity');

    // A cancelled order is no longer a supply: it leaves the tables and counts as cancelled.
    const before = r.docs.reduce((a, d) => a + d.cancelled, 0);
    await db.execute(sql`update shipments set status = 'cancelled' where order_id = ${mumbai}`);
    const after = await gstReturn(admin, { month: MONTH });
    expect(after.docs.reduce((a, d) => a + d.cancelled, 0)).toBeGreaterThan(before);
    expect(after.totals.invoices).toBeLessThan(r.totals.invoices);
  });

  it('needs a valid month and reports.read', async () => {
    const admin = await actor('admin@gurukulam.test');
    await expect(gstReturn(admin, { month: '2027-13' })).rejects.toThrow(/month/);
    const manager = await actor('manager.gk-blr-n@gurukulam.test');
    await expect(gstReturn(manager, { month: MONTH })).rejects.toThrow();
  });
});
