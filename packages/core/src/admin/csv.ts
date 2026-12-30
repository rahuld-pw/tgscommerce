import { type Executor, schema, sql, type Tx } from '@gk/db';
import { kitInputSchema, productInputSchema, skuInputSchema } from '@gk/validators';
import Papa from 'papaparse';
import { z } from 'zod';
import { invalidateCatalogMeta, invalidateServiceable, invalidateStock } from '../availability';
import { DomainError, invalid } from '../errors';
import { type AdminContext, adminTx, type Audit } from './tx';
import { refreshDerivedKitPrices, writeKit, writeProduct, writeSku } from './catalog';

export const CSV_MAX_BYTES = 2 * 1024 * 1024;
export const CSV_MAX_ROWS = 5000;

export type CsvKind = 'products' | 'kits' | 'prices';

export interface RowError {
  /** 1-based line number in the file, header = line 1. */
  row: number;
  field?: string;
  message: string;
}

export interface ImportResult {
  kind: CsvKind;
  dryRun: boolean;
  rows: number;
  created: number;
  updated: number;
  unchanged: number;
  errors: RowError[];
  /** True when changes were written (not a dry run and no errors). */
  applied: boolean;
}

// ---------------------------------------------------------------- columns

export const PRODUCT_COLUMNS = [
  'product_slug',
  'product_name',
  'category_slug',
  'status',
  'description',
  'brand',
  'board',
  'subject',
  'language',
  'author',
  'isbn',
  'edition',
  'hsn_code',
  'gst_rate_percent',
  'grades',
  'school_slugs',
  'kit_only',
  'sku_code',
  'sku_title',
  'options',
  'mrp_inr',
  'price_inr',
  'weight_g',
  'barcode',
  'sku_active',
] as const;

export const KIT_COLUMNS = [
  'kit_slug',
  'kit_name',
  'category_slug',
  'status',
  'kit_sku_code',
  'hsn_code',
  'gst_rate_percent',
  'school_slug',
  'grade',
  'academic_year',
  'stock_mode',
  'pricing_mode',
  'fixed_price_inr',
  'discount_type',
  'discount_value',
  'contents',
  'component_sku_code',
  'component_qty',
  'component_optional',
] as const;

export const PRICE_COLUMNS = [
  'sku_code',
  'product_name',
  'sku_title',
  'mrp_inr',
  'price_inr',
] as const;

/** Columns the file must have (a heading; hsn_code may be left blank, D-184). */
export const PRODUCT_REQUIRED = [
  'product_slug',
  'product_name',
  'category_slug',
  'hsn_code',
  'gst_rate_percent',
  'sku_code',
  'sku_title',
  'mrp_inr',
  'price_inr',
] as const;
export const KIT_REQUIRED = [
  'kit_slug',
  'kit_name',
  'category_slug',
  'kit_sku_code',
  'hsn_code',
  'gst_rate_percent',
  'stock_mode',
  'pricing_mode',
] as const;
export const PRICE_REQUIRED = ['sku_code', 'mrp_inr', 'price_inr'] as const;

/**
 * What each column needs, for the import page's field guide (D-196):
 * `required` = a value on every row, `conditional` = needed on some rows (the hint says when),
 * `optional` = may be blank, `ignored` = only there to help you read the file.
 */
export type CsvFieldNeed = 'required' | 'conditional' | 'optional' | 'ignored';

const FIELD_NEEDS: Record<CsvKind, Partial<Record<string, CsvFieldNeed>>> = {
  products: {
    product_slug: 'required',
    product_name: 'required',
    category_slug: 'required',
    gst_rate_percent: 'required',
    sku_code: 'required',
    sku_title: 'required',
    mrp_inr: 'required',
    price_inr: 'required',
  },
  kits: {
    kit_slug: 'required',
    kit_name: 'required',
    category_slug: 'required',
    kit_sku_code: 'required',
    gst_rate_percent: 'required',
    stock_mode: 'required',
    pricing_mode: 'required',
    fixed_price_inr: 'conditional',
    discount_type: 'conditional',
    discount_value: 'conditional',
    component_sku_code: 'conditional',
    component_qty: 'conditional',
  },
  prices: {
    sku_code: 'required',
    mrp_inr: 'required',
    price_inr: 'required',
    product_name: 'ignored',
    sku_title: 'ignored',
  },
};

export interface CsvField {
  column: string;
  need: CsvFieldNeed;
  /** The heading must be in the file, even when the cells are blank. */
  headerRequired: boolean;
}

/** Every column of an import, in file order, with what it needs. */
export function csvFields(kind: CsvKind): CsvField[] {
  const [columns, required]: [readonly string[], readonly string[]] =
    kind === 'products'
      ? [PRODUCT_COLUMNS, PRODUCT_REQUIRED]
      : kind === 'kits'
        ? [KIT_COLUMNS, KIT_REQUIRED]
        : [PRICE_COLUMNS, PRICE_REQUIRED];
  return columns.map((column) => ({
    column,
    need: FIELD_NEEDS[kind][column] ?? 'optional',
    headerRequired: required.includes(column),
  }));
}

/** A blank file with the headings only, to fill in. */
export function csvTemplate(kind: CsvKind): string {
  return `\uFEFF${csvFields(kind)
    .map((f) => f.column)
    .join(',')}\r\n`;
}

// ---------------------------------------------------------------- cell helpers

/** "299", "299.5", "1,299.50" → paise. Rejects more than 2 decimals and negatives. */
export function parseRupees(v: string): number {
  const s = v.replace(/[,\s₹]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw new Error('expected an amount in rupees, e.g. 299 or 299.50');
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function formatRupees(paise: number): string {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
}

/** GST percent "5", "12", "0" → basis points. */
function parsePercentBp(v: string): number {
  const s = v.trim().replace('%', '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('expected a percentage, e.g. 5 or 12');
  return Math.round(Number(s) * 100);
}

const list = (v: string) =>
  v
    .split(/[;|]/)
    .map((x) => x.trim())
    .filter(Boolean);

function parseBool(v: string, fallback: boolean): boolean {
  const s = v.trim().toLowerCase();
  if (s === '') return fallback;
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  throw new Error('expected yes or no');
}

function parseOptions(v: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of list(v)) {
    const i = pair.indexOf('=');
    if (i <= 0) throw new Error('options look like size=24;colour=navy');
    out[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
  return out;
}

function parseGrade(v: string): number {
  const s = v.trim().toLowerCase();
  const named: Record<string, number> = { nursery: -2, lkg: -1, ukg: 0 };
  if (s in named) return named[s]!;
  const n = Number(s.replace(/^class\s*/, ''));
  if (!Number.isInteger(n)) throw new Error('grades are Nursery, LKG, UKG or 1–12');
  return n;
}

/** Undo the export's formula-injection guard. */
const unguard = (v: string) => (/^'[=+\-@\t\r]/.test(v) ? v.slice(1) : v);
/** Spreadsheet formula-injection guard: text cells that start with = + - @ get a leading '. */
const guard = (v: string) => (/^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v);

export function toCsv(
  columns: readonly string[],
  rows: Record<string, string | number | boolean | null | undefined>[],
): string {
  const data = rows.map((r) =>
    columns.map((c) => {
      const v = r[c];
      if (v == null) return '';
      if (typeof v === 'boolean') return v ? 'yes' : 'no';
      return guard(String(v));
    }),
  );
  // BOM so Excel opens UTF-8 (₹, Hindi) correctly.
  return `\uFEFF${Papa.unparse({ fields: [...columns], data }, { newline: '\r\n' })}`;
}

interface ParsedCsv {
  rows: { line: number; cells: Record<string, string> }[];
  errors: RowError[];
}

export function parseCsv(
  text: string,
  columns: readonly string[],
  required: readonly string[],
): ParsedCsv {
  if (Buffer.byteLength(text) > CSV_MAX_BYTES) throw invalid('file too large (max 2 MB)');
  const res = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const errors: RowError[] = res.errors.map((e) => ({ row: (e.row ?? 0) + 2, message: e.message }));
  const header = res.meta.fields ?? [];
  const missing = required.filter((c) => !header.includes(c));
  if (missing.length)
    return { rows: [], errors: [{ row: 1, message: `missing columns: ${missing.join(', ')}` }] };
  const unknown = header.filter((h) => !columns.includes(h));
  if (unknown.length)
    errors.push({ row: 1, message: `unknown columns ignored: ${unknown.join(', ')}` });
  if (res.data.length > CSV_MAX_ROWS)
    return { rows: [], errors: [{ row: 1, message: `too many rows (max ${CSV_MAX_ROWS})` }] };
  const rows = res.data.map((r, i) => {
    const cells: Record<string, string> = {};
    for (const c of columns) cells[c] = unguard((r[c] ?? '').trim());
    return { line: i + 2, cells };
  });
  // "unknown columns" is only a warning; keep it out of the blocking errors.
  return { rows, errors: errors.filter((e) => !e.message.startsWith('unknown columns')) };
}

function zodErrors(
  line: number,
  err: z.ZodError,
  fieldMap: Record<string, string> = {},
): RowError[] {
  return err.issues.map((i) => {
    const key = String(i.path[0] ?? '');
    return { row: line, field: fieldMap[key] ?? key, message: i.message };
  });
}

/** Run a converter per cell and collect errors instead of throwing. */
function cell<T>(errors: RowError[], line: number, field: string, fn: () => T): T | undefined {
  try {
    return fn();
  } catch (e) {
    errors.push({ row: line, field, message: (e as Error).message });
    return undefined;
  }
}

class DryRunRollback extends Error {}

async function runImport(
  ctx: AdminContext,
  kind: CsvKind,
  dryRun: boolean,
  rowCount: number,
  errors: RowError[],
  work: (
    tx: Tx,
    audit: Audit,
    errors: RowError[],
  ) => Promise<{ created: number; updated: number; unchanged: number }>,
): Promise<ImportResult> {
  const base = { kind, dryRun, rows: rowCount };
  if (errors.length)
    return { ...base, created: 0, updated: 0, unchanged: 0, errors, applied: false };
  let counts = { created: 0, updated: 0, unchanged: 0 };
  try {
    await adminTx(ctx, 'catalog.import', async (tx, audit) => {
      counts = await work(tx, audit, errors);
      // Errors found while writing (unknown references, constraint violations) roll back too.
      if (errors.length || dryRun) throw new DryRunRollback();
      await audit({
        action: 'catalog.import',
        entityType: kind,
        after: { rows: rowCount, ...counts },
      });
    });
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
  }
  const applied = !dryRun && errors.length === 0;
  if (applied) {
    invalidateCatalogMeta();
    invalidateStock();
    invalidateServiceable();
  }
  return { ...base, ...counts, errors, applied };
}

/** Lookup maps used by the importers (resolved inside the import transaction). */
async function lookups(tx: Executor) {
  const [cats, schools] = await Promise.all([
    tx.select({ id: schema.categories.id, slug: schema.categories.slug }).from(schema.categories),
    tx.select({ id: schema.schools.id, slug: schema.schools.slug }).from(schema.schools),
  ]);
  return {
    categories: new Map(cats.map((c) => [c.slug, c.id])),
    schools: new Map(schools.map((s) => [s.slug, s.id])),
  };
}

/** Savepoint per entity so one bad row is reported without aborting the whole transaction. */
async function attempt(tx: Tx, errors: RowError[], line: number, fn: (tx: Tx) => Promise<void>) {
  try {
    await tx.transaction(fn);
  } catch (e) {
    const err = e instanceof DomainError ? e : null;
    errors.push({
      row: line,
      message: err
        ? err.message
        : ((e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message),
    });
  }
}

// ---------------------------------------------------------------- products (one row per SKU)

export async function exportProductsCsv(db: Executor): Promise<string> {
  const rows = (await db.execute(sql`
    select p.slug as product_slug, p.name as product_name, c.slug as category_slug, p.status, p.description,
      p.brand, p.board, p.subject, p.language, p.author, p.isbn, p.edition, p.hsn_code, p.gst_rate_bp,
      (select string_agg(case g.grade when -2 then 'Nursery' when -1 then 'LKG' when 0 then 'UKG' else g.grade::text end, ';' order by g.grade)
        from product_grades g where g.product_id = p.id) as grades,
      (select string_agg(sc.slug, ';' order by sc.slug) from product_schools ps join schools sc on sc.id = ps.school_id where ps.product_id = p.id) as school_slugs,
      p.kit_only,
      s.sku_code, s.title as sku_title, s.options, s.mrp_paise, s.price_paise, s.weight_g, s.barcode, s.active as sku_active
    from products p join categories c on c.id = p.category_id join skus s on s.product_id = p.id
    where p.type = 'standard'
    order by c.path, p.name, s.sort, s.sku_code`)) as unknown as Record<string, unknown>[];
  return toCsv(
    PRODUCT_COLUMNS,
    rows.map((r) => ({
      ...(r as Record<string, string>),
      gst_rate_percent: String(Number(r.gst_rate_bp) / 100),
      options: Object.entries((r.options ?? {}) as Record<string, string>)
        .map(([k, v]) => `${k}=${v}`)
        .join(';'),
      mrp_inr: formatRupees(Number(r.mrp_paise)),
      price_inr: formatRupees(Number(r.price_paise)),
      weight_g: Number(r.weight_g),
      kit_only: Boolean(r.kit_only),
      sku_active: Boolean(r.sku_active),
    })),
  );
}

export async function importProductsCsv(
  ctx: AdminContext,
  text: string,
  opts: { dryRun: boolean },
): Promise<ImportResult> {
  const required = PRODUCT_REQUIRED;
  const { rows, errors } = parseCsv(text, PRODUCT_COLUMNS, required);

  // Parse every row; group SKUs by product slug.
  type Group = {
    line: number;
    product: Record<string, unknown>;
    schoolSlugs: string[];
    categorySlug: string;
    skus: { line: number; data: Record<string, unknown> }[];
  };
  const groups = new Map<string, Group>();
  for (const { line, cells: c } of rows) {
    const gst = cell(errors, line, 'gst_rate_percent', () => parsePercentBp(c.gst_rate_percent!));
    const grades = cell(errors, line, 'grades', () => list(c.grades!).map(parseGrade));
    const options = cell(errors, line, 'options', () => parseOptions(c.options!));
    const mrp = cell(errors, line, 'mrp_inr', () => parseRupees(c.mrp_inr!));
    const price = cell(errors, line, 'price_inr', () => parseRupees(c.price_inr!));
    const active = cell(errors, line, 'sku_active', () => parseBool(c.sku_active!, true));
    // D-204: blank (or an older file without the column) leaves the setting as it is.
    const kitOnly = c.kit_only
      ? cell(errors, line, 'kit_only', () => parseBool(c.kit_only!, false))
      : undefined;
    const weight = c.weight_g
      ? cell(errors, line, 'weight_g', () => {
          const n = Number(c.weight_g);
          if (!Number.isInteger(n)) throw new Error('whole grams');
          return n;
        })
      : 0;
    const product = {
      name: c.product_name,
      slug: c.product_slug,
      status: c.status || 'active',
      description: c.description ?? '',
      brand: c.brand,
      board: c.board,
      subject: c.subject,
      language: c.language,
      author: c.author,
      isbn: c.isbn,
      edition: c.edition,
      hsnCode: c.hsn_code,
      gstRateBp: gst,
      grades,
      kitOnly,
    };
    const slug = (c.product_slug ?? '').toLowerCase();
    const existing = groups.get(slug);
    if (existing) {
      // Product-level columns must agree across a product's SKU rows.
      for (const k of ['name', 'status', 'hsnCode', 'gstRateBp', 'kitOnly'] as const) {
        if (JSON.stringify(existing.product[k]) !== JSON.stringify(product[k]))
          errors.push({
            row: line,
            field: k,
            message: `differs from line ${existing.line} for the same product`,
          });
      }
    }
    const group: Group = existing ?? {
      line,
      product,
      schoolSlugs: list(c.school_slugs ?? ''),
      categorySlug: c.category_slug ?? '',
      skus: [],
    };
    group.skus.push({
      line,
      data: {
        skuCode: c.sku_code,
        title: c.sku_title,
        options,
        mrpPaise: mrp,
        pricePaise: price,
        weightG: weight,
        barcode: c.barcode,
        active,
      },
    });
    groups.set(slug, group);
  }

  const seenCodes = new Map<string, number>();
  for (const g of groups.values()) {
    for (const s of g.skus) {
      const code = String(s.data.skuCode ?? '').toUpperCase();
      if (seenCodes.has(code))
        errors.push({
          row: s.line,
          field: 'sku_code',
          message: `duplicate of line ${seenCodes.get(code)}`,
        });
      seenCodes.set(code, s.line);
    }
  }

  return runImport(ctx, 'products', opts.dryRun, rows.length, errors, async (tx, audit, errs) => {
    const { categories, schools } = await lookups(tx);
    const counts = { created: 0, updated: 0, unchanged: 0 };
    const priceChanged: string[] = [];
    for (const g of groups.values()) {
      const categoryId = categories.get(g.categorySlug);
      if (!categoryId) {
        errs.push({
          row: g.line,
          field: 'category_slug',
          message: `unknown category ${g.categorySlug}`,
        });
        continue;
      }
      const schoolIds: string[] = [];
      for (const s of g.schoolSlugs) {
        const id = schools.get(s);
        if (id) schoolIds.push(id);
        else errs.push({ row: g.line, field: 'school_slugs', message: `unknown school ${s}` });
      }
      const [current] = await tx
        .select()
        .from(schema.products)
        .where(sql`${schema.products.slug} = ${String(g.product.slug).toLowerCase()}`);
      if (current && current.type !== 'standard') {
        errs.push({ row: g.line, field: 'product_slug', message: 'this slug belongs to a kit' });
        continue;
      }
      const parsed = productInputSchema.safeParse({
        ...g.product,
        id: current?.id,
        categoryId,
        schoolIds,
      });
      if (!parsed.success) {
        errs.push(
          ...zodErrors(g.line, parsed.error, {
            slug: 'product_slug',
            name: 'product_name',
            hsnCode: 'hsn_code',
            gstRateBp: 'gst_rate_percent',
          }),
        );
        continue;
      }
      let productId = current?.id;
      await attempt(tx, errs, g.line, async (sp) => {
        const row = await writeProduct(sp, audit, parsed.data);
        productId = row.id;
      });
      if (!productId) continue;
      if (current) counts.updated++;
      else counts.created++;

      for (const s of g.skus) {
        const code = String(s.data.skuCode ?? '').toUpperCase();
        const [sku] = await tx
          .select()
          .from(schema.skus)
          .where(sql`${schema.skus.skuCode} = ${code}`);
        if (sku && sku.productId !== productId) {
          errs.push({
            row: s.line,
            field: 'sku_code',
            message: 'SKU code belongs to another product',
          });
          continue;
        }
        const parsedSku = skuInputSchema.safeParse({
          ...s.data,
          id: sku?.id,
          productId,
          sort: g.skus.indexOf(s),
        });
        if (!parsedSku.success) {
          errs.push(
            ...zodErrors(s.line, parsedSku.error, {
              skuCode: 'sku_code',
              title: 'sku_title',
              mrpPaise: 'mrp_inr',
              pricePaise: 'price_inr',
            }),
          );
          continue;
        }
        await attempt(tx, errs, s.line, async (sp) => {
          await writeSku(sp, audit, parsedSku.data);
        });
        if (
          sku &&
          (sku.pricePaise !== parsedSku.data.pricePaise || sku.mrpPaise !== parsedSku.data.mrpPaise)
        )
          priceChanged.push(sku.id);
      }
    }
    await refreshDerivedKitPrices(tx, audit, priceChanged);
    return counts;
  });
}

// ---------------------------------------------------------------- prices

export async function exportPricesCsv(db: Executor): Promise<string> {
  const rows = (await db.execute(sql`
    select s.sku_code, p.name as product_name, s.title as sku_title, s.mrp_paise, s.price_paise
    from skus s join products p on p.id = s.product_id
    left join kits k on k.sku_id = s.id
    where k.pricing_mode is distinct from 'components_minus_discount'
    order by p.name, s.sort`)) as unknown as {
    sku_code: string;
    product_name: string;
    sku_title: string;
    mrp_paise: number;
    price_paise: number;
  }[];
  return toCsv(
    PRICE_COLUMNS,
    rows.map((r) => ({
      ...r,
      mrp_inr: formatRupees(r.mrp_paise),
      price_inr: formatRupees(r.price_paise),
    })),
  );
}

/** Bulk price update by SKU code. Derived-price kits are recomputed, not imported. */
export async function importPricesCsv(
  ctx: AdminContext,
  text: string,
  opts: { dryRun: boolean },
): Promise<ImportResult> {
  const { rows, errors } = parseCsv(text, PRICE_COLUMNS, PRICE_REQUIRED);
  const parsed: { line: number; code: string; mrp: number; price: number }[] = [];
  const seen = new Map<string, number>();
  for (const { line, cells: c } of rows) {
    const code = (c.sku_code ?? '').toUpperCase();
    const mrp = cell(errors, line, 'mrp_inr', () => parseRupees(c.mrp_inr!));
    const price = cell(errors, line, 'price_inr', () => parseRupees(c.price_inr!));
    if (seen.has(code))
      errors.push({ row: line, field: 'sku_code', message: `duplicate of line ${seen.get(code)}` });
    seen.set(code, line);
    if (mrp !== undefined && price !== undefined) {
      if (price > mrp)
        errors.push({ row: line, field: 'price_inr', message: 'price is above MRP' });
      parsed.push({ line, code, mrp, price });
    }
  }
  return runImport(ctx, 'prices', opts.dryRun, rows.length, errors, async (tx, audit, errs) => {
    const counts = { created: 0, updated: 0, unchanged: 0 };
    const changed: string[] = [];
    for (const r of parsed) {
      const [row] = (await tx.execute(sql`
        select s.id, s.mrp_paise, s.price_paise, k.pricing_mode from skus s left join kits k on k.sku_id = s.id
        where s.sku_code = ${r.code} for update of s`)) as unknown as {
        id: string;
        mrp_paise: number;
        price_paise: number;
        pricing_mode: string | null;
      }[];
      if (!row) {
        errs.push({ row: r.line, field: 'sku_code', message: `unknown SKU ${r.code}` });
        continue;
      }
      if (row.pricing_mode === 'components_minus_discount') {
        errs.push({
          row: r.line,
          field: 'sku_code',
          message: 'this kit is priced from its components',
        });
        continue;
      }
      if (row.mrp_paise === r.mrp && row.price_paise === r.price) {
        counts.unchanged++;
        continue;
      }
      await tx
        .update(schema.skus)
        .set({ mrpPaise: r.mrp, pricePaise: r.price, updatedAt: new Date() })
        .where(sql`${schema.skus.id} = ${row.id}`);
      await audit({
        action: 'sku.price_change',
        entityType: 'sku',
        entityId: row.id,
        before: { mrpPaise: row.mrp_paise, pricePaise: row.price_paise },
        after: { mrpPaise: r.mrp, pricePaise: r.price, source: 'csv' },
      });
      changed.push(row.id);
      counts.updated++;
    }
    await refreshDerivedKitPrices(tx, audit, changed);
    return counts;
  });
}

// ---------------------------------------------------------------- kits (one row per component)

export async function exportKitsCsv(db: Executor): Promise<string> {
  const rows = (await db.execute(sql`
    select p.slug as kit_slug, p.name as kit_name, c.slug as category_slug, p.status, s.sku_code as kit_sku_code,
      p.hsn_code, p.gst_rate_bp, sc.slug as school_slug, k.grade, k.academic_year, k.stock_mode, k.pricing_mode,
      s.price_paise, k.kit_discount_type, k.kit_discount_value, array_to_string(k.contents, ';') as contents,
      cs.sku_code as component_sku_code, kc.quantity as component_qty, kc.optional as component_optional
    from kits k join skus s on s.id = k.sku_id join products p on p.id = s.product_id join categories c on c.id = p.category_id
    left join schools sc on sc.id = k.school_id
    left join kit_components kc on kc.kit_sku_id = k.sku_id left join skus cs on cs.id = kc.component_sku_id
    order by p.name, kc.sort`)) as unknown as Record<string, unknown>[];
  return toCsv(
    KIT_COLUMNS,
    rows.map((r) => ({
      ...(r as Record<string, string>),
      gst_rate_percent: String(Number(r.gst_rate_bp) / 100),
      grade: r.grade == null ? '' : String(r.grade),
      fixed_price_inr: r.pricing_mode === 'fixed' ? formatRupees(Number(r.price_paise)) : '',
      discount_type: (r.kit_discount_type as string | null) ?? '',
      // Percent discounts are written as percentages (5 = 5%), flat ones in rupees.
      discount_value:
        r.kit_discount_type === 'percent'
          ? String(Number(r.kit_discount_value) / 100)
          : r.kit_discount_type === 'flat'
            ? formatRupees(Number(r.kit_discount_value))
            : '',
      // Packed kits (D-124) have one row with the component columns empty.
      component_qty: r.component_sku_code == null ? '' : Number(r.component_qty),
      component_optional: r.component_sku_code == null ? '' : Boolean(r.component_optional),
    })),
  );
}

export async function importKitsCsv(
  ctx: AdminContext,
  text: string,
  opts: { dryRun: boolean },
): Promise<ImportResult> {
  const required = KIT_REQUIRED;
  const { rows, errors } = parseCsv(text, KIT_COLUMNS, required);
  type Group = {
    line: number;
    cells: Record<string, string>;
    components: { line: number; code: string; qty: number; optional: boolean }[];
  };
  const groups = new Map<string, Group>();
  for (const { line, cells: c } of rows) {
    const slug = (c.kit_slug ?? '').toLowerCase();
    const g = groups.get(slug) ?? { line, cells: c, components: [] };
    groups.set(slug, g);
    // A packed kit's row leaves the component columns empty.
    if (!c.component_sku_code?.trim()) continue;
    const qty = cell(errors, line, 'component_qty', () => {
      const n = Number(c.component_qty);
      if (!Number.isInteger(n) || n < 1) throw new Error('quantity must be a whole number ≥ 1');
      return n;
    });
    const optional = cell(errors, line, 'component_optional', () =>
      parseBool(c.component_optional!, false),
    );
    if (qty !== undefined && optional !== undefined)
      g.components.push({ line, code: (c.component_sku_code ?? '').toUpperCase(), qty, optional });
    groups.set(slug, g);
  }

  return runImport(ctx, 'kits', opts.dryRun, rows.length, errors, async (tx, audit, errs) => {
    const { categories, schools } = await lookups(tx);
    const counts = { created: 0, updated: 0, unchanged: 0 };
    for (const g of groups.values()) {
      const c = g.cells;
      const before = errs.length;
      const categoryId = categories.get(c.category_slug!);
      if (!categoryId)
        errs.push({
          row: g.line,
          field: 'category_slug',
          message: `unknown category ${c.category_slug}`,
        });
      const schoolId = c.school_slug ? schools.get(c.school_slug) : null;
      if (schoolId === undefined)
        errs.push({
          row: g.line,
          field: 'school_slug',
          message: `unknown school ${c.school_slug}`,
        });
      const components: { skuId: string; quantity: number; optional: boolean }[] = [];
      for (const comp of g.components) {
        const [s] = await tx
          .select({ id: schema.skus.id })
          .from(schema.skus)
          .where(sql`${schema.skus.skuCode} = ${comp.code}`);
        if (!s)
          errs.push({
            row: comp.line,
            field: 'component_sku_code',
            message: `unknown SKU ${comp.code}`,
          });
        else components.push({ skuId: s.id, quantity: comp.qty, optional: comp.optional });
      }
      const gst = cell(errs, g.line, 'gst_rate_percent', () => parsePercentBp(c.gst_rate_percent!));
      const grade = c.grade ? cell(errs, g.line, 'grade', () => parseGrade(c.grade!)) : null;
      const fixed = c.fixed_price_inr
        ? cell(errs, g.line, 'fixed_price_inr', () => parseRupees(c.fixed_price_inr!))
        : null;
      const discountType = c.discount_type?.toLowerCase();
      const discount = discountType
        ? cell(errs, g.line, 'discount_value', () => ({
            type: discountType as 'percent' | 'flat',
            value:
              discountType === 'percent'
                ? parsePercentBp(c.discount_value!)
                : parseRupees(c.discount_value!),
          }))
        : null;
      if (errs.length > before) continue;

      const [current] = await tx
        .select()
        .from(schema.products)
        .where(sql`${schema.products.slug} = ${c.kit_slug!.toLowerCase()}`);
      if (current && current.type !== 'kit') {
        errs.push({
          row: g.line,
          field: 'kit_slug',
          message: 'this slug belongs to a standard product',
        });
        continue;
      }
      const parsed = kitInputSchema.safeParse({
        productId: current?.id,
        name: c.kit_name,
        slug: c.kit_slug,
        status: c.status || 'active',
        categoryId,
        skuCode: c.kit_sku_code,
        hsnCode: c.hsn_code,
        gstRateBp: gst,
        schoolId,
        grade,
        academicYear: c.academic_year || null,
        stockMode: c.stock_mode,
        pricingMode: c.pricing_mode,
        fixedPricePaise: fixed,
        discount,
        components,
        contents: list(c.contents ?? ''),
      });
      if (!parsed.success) {
        errs.push(
          ...zodErrors(g.line, parsed.error, {
            slug: 'kit_slug',
            name: 'kit_name',
            fixedPricePaise: 'fixed_price_inr',
            discount: 'discount_value',
          }),
        );
        continue;
      }
      await attempt(tx, errs, g.line, async (sp) => {
        await writeKit(sp, audit, parsed.data);
      });
      if (current) counts.updated++;
      else counts.created++;
    }
    return counts;
  });
}

export const csvKinds = z.enum(['products', 'kits', 'prices']);

export const CSV_EXPORTERS: Record<CsvKind, (db: Executor) => Promise<string>> = {
  products: exportProductsCsv,
  kits: exportKitsCsv,
  prices: exportPricesCsv,
};
export const CSV_IMPORTERS: Record<
  CsvKind,
  (ctx: AdminContext, text: string, opts: { dryRun: boolean }) => Promise<ImportResult>
> = {
  products: importProductsCsv,
  kits: importKitsCsv,
  prices: importPricesCsv,
};
