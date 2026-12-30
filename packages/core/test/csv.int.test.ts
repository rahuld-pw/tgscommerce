import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema, sql } from '@gk/db';
import {
  type AdminContext,
  exportKitsCsv,
  exportPricesCsv,
  exportProductsCsv,
  formatRupees,
  getProductDetail,
  importKitsCsv,
  importPricesCsv,
  importProductsCsv,
  parseCsv,
  parseRupees,
  toCsv,
} from '../src';
import { actor, db, handle, sku } from './helpers';

let admin: AdminContext;
let manager: AdminContext;
beforeAll(async () => {
  admin = await actor('catalog@penpencil.test');
  manager = await actor('manager.gk-blr-n@penpencil.test');
});
afterAll(() => handle.close());

const price = async (code: string) =>
  (
    await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.skuCode} = ${code}`)
  )[0]!;

describe('cell helpers', () => {
  it('rupees ↔ paise', () => {
    expect(parseRupees('299')).toBe(29_900);
    expect(parseRupees('1,299.5')).toBe(129_950);
    expect(parseRupees('₹ 0.05')).toBe(5);
    expect(() => parseRupees('12.345')).toThrow();
    expect(() => parseRupees('-5')).toThrow();
    expect(formatRupees(129_905)).toBe('1299.05');
  });

  it('guards spreadsheet formulas on export and undoes it on import', () => {
    const csv = toCsv(['a', 'b'], [{ a: '=HYPERLINK("x")', b: '-2' }]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(',-2');
    const parsed = parseCsv(csv, ['a', 'b'], ['a']);
    expect(parsed.rows[0]!.cells.a).toBe('=HYPERLINK("x")');
  });

  it('reports missing columns', () => {
    expect(
      parseCsv('sku_code\nX', ['sku_code', 'price_inr'], ['sku_code', 'price_inr']).errors[0]!
        .message,
    ).toMatch(/missing columns: price_inr/);
  });
});

describe('products CSV', () => {
  it('export → import round-trip changes nothing', async () => {
    const csv = await exportProductsCsv(db);
    const r = await importProductsCsv(admin, csv, { dryRun: false });
    expect(r.errors).toEqual([]);
    expect(r.created).toBe(0);
    expect(r.updated).toBeGreaterThan(30);
    expect(await exportProductsCsv(db)).toBe(csv);
  });

  it('dry run validates and reports but writes nothing', async () => {
    const csv = [
      'product_slug,product_name,category_slug,hsn_code,gst_rate_percent,grades,sku_code,sku_title,options,mrp_inr,price_inr',
      'chart-paper,Chart Paper (10 sheets),stationery,4802,12,1;2,CHART-10-W,White,colour=white,60,55',
      'chart-paper,Chart Paper (10 sheets),stationery,4802,12,1;2,CHART-10-Y,Yellow,colour=yellow,60,55',
    ].join('\n');
    const dry = await importProductsCsv(admin, csv, { dryRun: true });
    expect(dry).toMatchObject({ errors: [], created: 1, applied: false });
    await expect(getProductDetail(db, 'chart-paper')).rejects.toThrow();

    const real = await importProductsCsv(admin, csv, { dryRun: false });
    expect(real.applied).toBe(true);
    const p = await getProductDetail(db, 'chart-paper');
    expect(p.skus.map((s) => s.skuCode)).toEqual(['CHART-10-W', 'CHART-10-Y']);
    expect(p.optionAxes).toEqual({ colour: ['white', 'yellow'] });
  });

  it('kit_only: true sets it, blank keeps it, false clears it (D-204)', async () => {
    const head =
      'product_slug,product_name,category_slug,hsn_code,gst_rate_percent,kit_only,sku_code,sku_title,mrp_inr,price_inr';
    const row = (k: string) =>
      `csv-kit-only,Kit-only compass,stationery,9017,12,${k},CSV-KO-1,One,90,80`;
    const run = async (k: string) => {
      const r = await importProductsCsv(admin, [head, row(k)].join('\n'), { dryRun: false });
      expect(r.errors).toEqual([]);
      return (await getProductDetail(db, 'csv-kit-only')).kitOnly;
    };
    expect(await run('yes')).toBe(true);
    expect(await run('')).toBe(true);
    expect(await exportProductsCsv(db)).toMatch(/csv-kit-only,[^\n]*,yes,CSV-KO-1/);
    expect(await run('no')).toBe(false);
  });

  it('row errors are reported with line numbers and nothing is applied', async () => {
    const before = await price('CHART-10-W');
    const csv = [
      'product_slug,product_name,category_slug,hsn_code,gst_rate_percent,sku_code,sku_title,mrp_inr,price_inr',
      'chart-paper,Chart Paper (10 sheets),stationery,4802,12,CHART-10-W,White,60,40',
      'bad-gst,Thing,stationery,4802,7,THING-1,One,10,5',
      'no-cat,Thing,nowhere,4802,12,THING-2,One,10,5',
      'pricey,Thing,stationery,4802,12,THING-3,One,10,50',
    ].join('\n');
    const r = await importProductsCsv(admin, csv, { dryRun: false });
    expect(r.applied).toBe(false);
    const byRow: Record<string, typeof r.errors> = {};
    for (const e of r.errors) (byRow[String(e.row)] ??= []).push(e);
    expect(byRow['3']?.[0]?.field).toBe('gst_rate_percent');
    expect(byRow['4']?.[0]?.message).toMatch(/unknown category/);
    expect(byRow['5']?.[0]?.message).toMatch(/price_above_mrp/);
    expect((await price('CHART-10-W')).pricePaise).toBe(before.pricePaise);
  });

  it('requires catalog.import permission', async () => {
    await expect(
      importProductsCsv(manager, await exportProductsCsv(db), { dryRun: true }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('prices CSV', () => {
  it('updates prices, audits them and re-prices derived kits', async () => {
    const csv = await exportPricesCsv(db);
    expect(csv).not.toContain('KIT-BLR-S-5'); // derived-price kit is not editable here
    const [atlas] = await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${sku('atlas')}`);
    const [kitBefore] = await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${sku('kit-blr-south-5')}`);
    const r = await importPricesCsv(
      admin,
      `sku_code,mrp_inr,price_inr\n${atlas!.skuCode},${formatRupees(atlas!.mrpPaise)},${formatRupees(atlas!.pricePaise - 2000)}\n`,
      { dryRun: false },
    );
    expect(r).toMatchObject({ updated: 1, errors: [], applied: true });
    const [kitAfter] = await db
      .select()
      .from(schema.skus)
      .where(sql`${schema.skus.id} = ${sku('kit-blr-south-5')}`);
    expect(kitBefore!.pricePaise - kitAfter!.pricePaise).toBe(1900); // ₹20 less 5%
    const again = await importPricesCsv(admin, csv, { dryRun: true });
    expect(again.errors).toEqual([]);
  });

  it('unknown SKU and duplicates are row errors', async () => {
    const r = await importPricesCsv(
      admin,
      'sku_code,mrp_inr,price_inr\nNOPE-1,10,5\nNOPE-1,10,5\n',
      { dryRun: false },
    );
    expect(r.errors).toMatchObject([{ row: 3, message: 'duplicate of line 2' }]);
    const unknown = await importPricesCsv(admin, 'sku_code,mrp_inr,price_inr\nNOPE-1,10,5\n', {
      dryRun: false,
    });
    expect(unknown.errors).toMatchObject([{ row: 2, message: 'unknown SKU NOPE-1' }]);
    expect(r.applied).toBe(false);
  });
});

describe('kits CSV', () => {
  it('export → import round-trip; new kit from rows', async () => {
    const csv = await exportKitsCsv(db);
    const r = await importKitsCsv(admin, csv, { dryRun: false });
    expect(r.errors).toEqual([]);
    expect(await exportKitsCsv(db)).toBe(csv);

    const add = [
      'kit_slug,kit_name,category_slug,kit_sku_code,hsn_code,gst_rate_percent,school_slug,grade,stock_mode,pricing_mode,discount_type,discount_value,component_sku_code,component_qty,component_optional',
      `art-kit-2,Art Kit Class 2,kits,KIT-ART-2,9609,12,penpencil-bengaluru-north,2,virtual,components_minus_discount,percent,10,${
        (
          await db
            .select()
            .from(schema.skus)
            .where(sql`${schema.skus.id} = ${sku('crayons-24')}`)
        )[0]!.skuCode
      },2,no`,
      `art-kit-2,Art Kit Class 2,kits,KIT-ART-2,9609,12,penpencil-bengaluru-north,2,virtual,components_minus_discount,percent,10,${
        (
          await db
            .select()
            .from(schema.skus)
            .where(sql`${schema.skus.id} = ${sku('watercolours')}`)
        )[0]?.skuCode ?? 'MISSING'
      },1,yes`,
    ].join('\n');
    const created = await importKitsCsv(admin, add, { dryRun: false });
    expect(created.errors).toEqual([]);
    expect(created.created).toBe(1);
  });
});
