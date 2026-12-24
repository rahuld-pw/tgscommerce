import { schema, sql } from '@gk/db';
import Papa from 'papaparse';
import type { AdminContext } from '../admin/tx';
import { assertCan } from '../authz';
import { invalid } from '../errors';
import { istMidnight } from '../time';
import { gstBreakup } from '@gk/pricing';

/**
 * GST returns export (DECISIONS D-163): GSTR-1 tables for one month and one seller GSTIN, from the
 * invoices and order lines the shop already stores. Every sale is to an unregistered buyer, so:
 * - B2CL: inter-state invoices over ₹1,00,000, listed one by one;
 * - B2CS: everything else, grouped by place of supply and rate, net of returns refunded that month;
 * - HSN summary: by HSN (shipping as SAC 996812) and rate, net of returns;
 * - document summary: the invoice series used, with cancelled ones.
 * Amounts are integer paise here; CSVs are in rupees in the GST offline tool's column layout.
 */

/** GST state codes (as GSTR-1 wants them: "29-Karnataka"). */
export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z]/g, '');
const ALIASES: Record<string, string> = {
  orissa: '21',
  pondicherry: '34',
  nctofdelhi: '07',
  newdelhi: '07',
  damananddiu: '26',
  dadraandnagarhaveli: '26',
  jammuandkashmirut: '01',
  uttaranchal: '05',
};
const BY_NAME = new Map(Object.entries(GST_STATES).map(([c, n]) => [norm(n), c]));

/** "29-Karnataka" for a state name, or null when it is not a known state. */
export function placeOfSupply(state: string | null | undefined): string | null {
  if (!state) return null;
  const s = state.trim();
  const m = /^(\d{2})\b/.exec(s);
  const code = m && GST_STATES[m[1]!] ? m[1]! : (BY_NAME.get(norm(s)) ?? ALIASES[norm(s)]);
  return code ? `${code}-${GST_STATES[code]}` : null;
}

/** Inter-state invoices above this go to B2CL (₹1,00,000 since 1 Aug 2024). */
export const B2CL_LIMIT_PAISE = 1_00_000_00;
/** SAC for delivery charges in the HSN summary. */
export const SHIPPING_SAC = '996812';

export interface GstTax {
  taxablePaise: number;
  igstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
}
export interface B2csRow extends GstTax {
  placeOfSupply: string;
  ratePct: number;
  interState: boolean;
}
export interface B2clRow extends GstTax {
  invoiceNo: string;
  invoiceDate: string;
  invoiceValuePaise: number;
  placeOfSupply: string;
  ratePct: number;
}
/** Invoices to registered buyers (institution bulk orders with a GSTIN, D-180). */
export interface B2bRow extends GstTax {
  receiverGstin: string;
  receiverName: string;
  invoiceNo: string;
  invoiceDate: string;
  invoiceValuePaise: number;
  placeOfSupply: string;
  ratePct: number;
}
export interface HsnRow extends GstTax {
  hsn: string;
  description: string;
  uqc: string;
  quantity: number;
  totalValuePaise: number;
  ratePct: number;
}
export interface DocRow {
  series: string;
  from: string;
  to: string;
  total: number;
  cancelled: number;
}
export interface GstReturn {
  month: string;
  gstin: string;
  sellerState: string | null;
  gstins: string[];
  b2b: B2bRow[];
  b2cs: B2csRow[];
  b2cl: B2clRow[];
  hsn: HsnRow[];
  docs: DocRow[];
  /** Outward supplies before returns, and the returns netted out. */
  totals: {
    invoices: number;
    gross: GstTax & { valuePaise: number };
    returns: GstTax & { valuePaise: number };
  };
  /** Things a person must handle (unknown states, returns against B2CL invoices). */
  warnings: string[];
}

const ZERO = (): GstTax => ({ taxablePaise: 0, igstPaise: 0, cgstPaise: 0, sgstPaise: 0 });
function add(a: GstTax, b: GstTax, sign = 1) {
  a.taxablePaise += sign * b.taxablePaise;
  a.igstPaise += sign * b.igstPaise;
  a.cgstPaise += sign * b.cgstPaise;
  a.sgstPaise += sign * b.sgstPaise;
}
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** One month's GSTR-1 tables for one GSTIN (admins, `reports.read`). */
export async function gstReturn(
  ctx: AdminContext,
  opts: { month: string; gstin?: string | null },
): Promise<GstReturn> {
  assertCan(ctx.actor, 'reports.read');
  if (!MONTH_RE.test(opts.month)) throw invalid('choose a month (YYYY-MM)');
  const [y, m] = opts.month.split('-').map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const from = istMidnight(`${opts.month}-01`).toISOString();
  const to = istMidnight(`${next}-01`).toISOString();
  const db = ctx.db;

  const gstins = (
    (await db.execute(sql`
      select distinct gstin from ${schema.locations} where gstin is not null order by gstin`)) as unknown as {
      gstin: string;
    }[]
  ).map((r) => r.gstin);
  const gstin = opts.gstin && gstins.includes(opts.gstin) ? opts.gstin : (gstins[0] ?? '');
  const [seller] = (await db.execute(sql`
    select state from ${schema.locations} where gstin = ${gstin} order by code limit 1`)) as unknown as {
    state: string | null;
  }[];
  const sellerPos = placeOfSupply(seller?.state ?? null);
  const warnings: string[] = [];

  // ---- invoices issued in the month for this GSTIN
  const invoices = (await db.execute(sql`
    select i.id, i.invoice_no, i.shipment_id, i.place_of_supply_state as pos, i.totals,
           i.issued_at, i.voided_at, s.status::text as shipment_status,
           bq.gstin as buyer_gstin, bq.institution_name as buyer_name
      from ${schema.invoices} i join ${schema.shipments} s on s.id = i.shipment_id
      left join lateral (select q.gstin, q.institution_name from ${schema.bulkQuotes} q
                          where q.order_id = s.order_id and q.gstin is not null limit 1) bq on true
     where i.seller_gstin = ${gstin} and i.issued_at >= ${from} and i.issued_at < ${to}
     order by i.invoice_no`)) as unknown as {
    id: string;
    invoice_no: string;
    shipment_id: string;
    pos: string;
    totals: {
      totalPaise: number;
      shipping: (GstTax & { chargedPaise: number; gstRateBp: number }) | null;
    };
    issued_at: string | Date;
    voided_at: string | null;
    shipment_status: string;
    buyer_gstin: string | null;
    buyer_name: string | null;
  }[];
  // Cancelled before supply (cancelled, expired, returned to origin) or voided: not a supply.
  const cancelled = (i: (typeof invoices)[number]) =>
    !!i.voided_at || ['cancelled', 'expired', 'rto_delivered'].includes(i.shipment_status);
  const live = invoices.filter((i) => !cancelled(i));

  const lines = live.length
    ? ((await db.execute(sql`
        select distinct on (oi.id) oi.id, si.shipment_id, oi.hsn_code as hsn, oi.product_name as name,
               oi.quantity::int as qty, oi.line_total_paise::int as value,
               oi.taxable_paise::int as taxable, oi.gst_rate_bp::int as rate_bp,
               oi.igst_paise::int as igst, oi.cgst_paise::int as cgst, oi.sgst_paise::int as sgst
          from ${schema.shipmentItems} si join ${schema.orderItems} oi on oi.id = si.order_item_id
         where si.shipment_id = any(${`{${live.map((i) => i.shipment_id).join(',')}}`}::uuid[])`)) as unknown as {
        id: string;
        shipment_id: string;
        hsn: string | null;
        name: string;
        qty: number;
        value: number;
        taxable: number;
        rate_bp: number;
        igst: number;
        cgst: number;
        sgst: number;
      }[])
    : [];
  const linesOf = Map.groupBy(lines, (l) => l.shipment_id);

  const b2cs = new Map<string, B2csRow>();
  const b2cl: B2clRow[] = [];
  const b2b: B2bRow[] = [];
  const b2bInvoices = new Set<string>();
  const hsn = new Map<string, HsnRow>();
  const gross = { ...ZERO(), valuePaise: 0 };
  const b2clInvoices = new Set<string>();
  const unknownStates = new Set<string>();

  const toB2cs = (pos: string, rateBp: number, t: GstTax, sign = 1) => {
    const key = `${pos}|${rateBp}`;
    const row =
      b2cs.get(key) ??
      ({
        placeOfSupply: pos,
        ratePct: rateBp / 100,
        interState: pos !== sellerPos,
        ...ZERO(),
      } as B2csRow);
    add(row, t, sign);
    b2cs.set(key, row);
  };
  const toHsn = (
    raw: string | null,
    description: string,
    rateBp: number,
    qty: number,
    value: number,
    t: GstTax,
    sign = 1,
  ) => {
    // Items without an HSN (D-184) are grouped on one blank-HSN row per rate.
    const code = raw?.trim() ?? '';
    const key = `${code}|${rateBp}`;
    const row =
      hsn.get(key) ??
      ({
        hsn: code,
        description,
        uqc: code === SHIPPING_SAC ? 'OTH' : 'NOS',
        quantity: 0,
        totalValuePaise: 0,
        ratePct: rateBp / 100,
        ...ZERO(),
      } as HsnRow);
    row.quantity += sign * qty;
    row.totalValuePaise += sign * value;
    add(row, t, sign);
    hsn.set(key, row);
  };
  const taxOf = (l: { taxable: number; igst: number; cgst: number; sgst: number }): GstTax => ({
    taxablePaise: Number(l.taxable),
    igstPaise: Number(l.igst),
    cgstPaise: Number(l.cgst),
    sgstPaise: Number(l.sgst),
  });

  for (const inv of live) {
    const pos = placeOfSupply(inv.pos);
    if (!pos) unknownStates.add(`${inv.invoice_no} (${inv.pos})`);
    const posKey = pos ?? sellerPos ?? '97-Other Territory';
    const invLines = linesOf.get(inv.shipment_id) ?? [];
    const ship = inv.totals.shipping;
    const value = Number(inv.totals.totalPaise);
    gross.valuePaise += value;
    const inter = posKey !== sellerPos;
    const isB2cl = !inv.buyer_gstin && inter && value > B2CL_LIMIT_PAISE;
    if (isB2cl) b2clInvoices.add(inv.id);
    const byRate = new Map<number, GstTax>();
    for (const l of invLines) {
      const t = taxOf(l);
      add(gross, t);
      const r = byRate.get(Number(l.rate_bp)) ?? ZERO();
      add(r, t);
      byRate.set(Number(l.rate_bp), r);
      toHsn(l.hsn, l.name, Number(l.rate_bp), Number(l.qty), Number(l.value), t);
    }
    if (ship && ship.chargedPaise > 0) {
      const t: GstTax = {
        taxablePaise: Number(ship.taxablePaise),
        igstPaise: Number(ship.igstPaise),
        cgstPaise: Number(ship.cgstPaise),
        sgstPaise: Number(ship.sgstPaise),
      };
      add(gross, t);
      const r = byRate.get(ship.gstRateBp) ?? ZERO();
      add(r, t);
      byRate.set(ship.gstRateBp, r);
      toHsn(SHIPPING_SAC, 'Delivery charges', ship.gstRateBp, 1, Number(ship.chargedPaise), t);
    }
    if (inv.buyer_gstin) b2bInvoices.add(inv.id);
    for (const [rateBp, t] of byRate) {
      if (inv.buyer_gstin)
        b2b.push({
          receiverGstin: inv.buyer_gstin,
          receiverName: inv.buyer_name ?? '',
          invoiceNo: inv.invoice_no,
          invoiceDate: new Date(inv.issued_at).toISOString(),
          invoiceValuePaise: value,
          placeOfSupply: posKey,
          ratePct: rateBp / 100,
          ...t,
        });
      else if (isB2cl)
        b2cl.push({
          invoiceNo: inv.invoice_no,
          invoiceDate: new Date(inv.issued_at).toISOString(),
          invoiceValuePaise: value,
          placeOfSupply: posKey,
          ratePct: rateBp / 100,
          ...t,
        });
      else toB2cs(posKey, rateBp, t);
    }
  }

  // ---- returns refunded this month (any original month), netted out of B2CS and HSN
  const rets = (await db.execute(sql`
    select ri.quantity::int as units, ri.refund_paise::int as refund, oi.hsn_code as hsn,
           oi.product_name as name, oi.line_total_paise::int as value, oi.taxable_paise::int as taxable,
           oi.gst_rate_bp::int as rate_bp, oi.igst_paise::int as igst, oi.cgst_paise::int as cgst,
           oi.sgst_paise::int as sgst, i.id as invoice_id, i.invoice_no, i.place_of_supply_state as pos,
           (i.totals->>'totalPaise')::int as invoice_total
      from ${schema.returnItems} ri
      join ${schema.returns} rt on rt.id = ri.return_id
      join ${schema.orderItems} oi on oi.id = ri.order_item_id
      join lateral (select r.processed_at from ${schema.refunds} r
                     where r.return_id = rt.id and r.status = 'processed'
                     order by r.processed_at limit 1) rf on true
      join lateral (select si.shipment_id from ${schema.shipmentItems} si
                     where si.order_item_id = oi.id limit 1) sh on true
      join ${schema.invoices} i on i.shipment_id = sh.shipment_id and i.voided_at is null
     where rt.source <> 'rto' and ri.refund_paise > 0 and i.seller_gstin = ${gstin}
       and rf.processed_at >= ${from} and rf.processed_at < ${to}`)) as unknown as {
    units: number;
    refund: number;
    hsn: string | null;
    name: string;
    value: number;
    taxable: number;
    rate_bp: number;
    igst: number;
    cgst: number;
    sgst: number;
    invoice_id: string;
    invoice_no: string;
    pos: string;
    invoice_total: number;
  }[];
  const isB2bInvoice = async (invoiceId: string) =>
    (
      (await db.execute(sql`
        select 1 from ${schema.invoices} i join ${schema.shipments} s on s.id = i.shipment_id
          join ${schema.bulkQuotes} q on q.order_id = s.order_id
         where i.id = ${invoiceId} and q.gstin is not null limit 1`)) as unknown as unknown[]
    ).length > 0;
  const returns = { ...ZERO(), valuePaise: 0 };
  for (const r of rets) {
    const share = Number(r.value) > 0 ? Math.min(1, Number(r.refund) / Number(r.value)) : 0;
    const t: GstTax = {
      taxablePaise: Math.round(Number(r.taxable) * share),
      igstPaise: Math.round(Number(r.igst) * share),
      cgstPaise: Math.round(Number(r.cgst) * share),
      sgstPaise: Math.round(Number(r.sgst) * share),
    };
    add(returns, t);
    returns.valuePaise += Number(r.refund);
    const pos = placeOfSupply(r.pos) ?? sellerPos ?? '97-Other Territory';
    if (b2bInvoices.has(r.invoice_id) || (await isB2bInvoice(r.invoice_id))) {
      warnings.push(
        `Return against B2B invoice ${r.invoice_no}: report it as a credit note (CDNR) by hand.`,
      );
      continue;
    }
    if (
      b2clInvoices.has(r.invoice_id) ||
      (pos !== sellerPos && Number(r.invoice_total) > B2CL_LIMIT_PAISE)
    ) {
      warnings.push(
        `Return against B2CL invoice ${r.invoice_no}: report it as a credit note (CDNUR) by hand.`,
      );
      continue;
    }
    toB2cs(pos, Number(r.rate_bp), t, -1);
    toHsn(r.hsn, r.name, Number(r.rate_bp), Number(r.units), Number(r.refund), t, -1);
  }
  // ---- size exchanges completed this month at this GSTIN's stores (D-167): a dearer size is
  // an extra supply, a cheaper one (credit note) a reduction; both over the counter, so the
  // place of supply is the store's state. Quantity 0: no goods left on balance.
  const exch = (await db.execute(sql`
    select x.difference_paise::int as diff, x.gst_rate_bp::int as rate_bp, x.hsn_code as hsn,
           oi.product_name as name, l.state
      from ${schema.sizeExchanges} x
      join ${schema.locations} l on l.id = x.location_id
      join ${schema.orderItems} oi on oi.id = x.order_item_id
     where x.status = 'completed' and x.difference_paise <> 0 and l.gstin = ${gstin}
       and x.completed_at >= ${from} and x.completed_at < ${to}`)) as unknown as {
    diff: number;
    rate_bp: number;
    hsn: string | null;
    name: string;
    state: string;
  }[];
  for (const x of exch) {
    const pos = placeOfSupply(x.state) ?? sellerPos ?? '97-Other Territory';
    const amount = Math.abs(Number(x.diff));
    const sign = Number(x.diff) > 0 ? 1 : -1;
    const t: GstTax = gstBreakup(amount, Number(x.rate_bp), pos === sellerPos);
    if (sign > 0) {
      add(gross, t);
      gross.valuePaise += amount;
    } else {
      add(returns, t);
      returns.valuePaise += amount;
    }
    toB2cs(pos, Number(x.rate_bp), t, sign);
    toHsn(x.hsn ?? '', x.name, Number(x.rate_bp), 0, amount, t, sign);
  }
  for (const s of unknownStates)
    warnings.push(`Unknown place of supply on invoice ${s}: counted as the seller's state.`);

  // ---- document summary: one row per invoice series (prefix before the running number)
  const series = Map.groupBy(invoices, (i) => i.invoice_no.replace(/\d+$/, ''));
  const docs: DocRow[] = [...series.entries()].map(([prefix, list]) => ({
    series: prefix,
    from: list[0]!.invoice_no,
    to: list[list.length - 1]!.invoice_no,
    total: list.length,
    cancelled: list.filter(cancelled).length,
  }));

  const sortPos = (a: B2csRow, b: B2csRow) =>
    a.placeOfSupply.localeCompare(b.placeOfSupply) || a.ratePct - b.ratePct;
  return {
    month: opts.month,
    gstin,
    sellerState: sellerPos,
    gstins,
    b2b,
    b2cs: [...b2cs.values()].sort(sortPos),
    b2cl,
    hsn: [...hsn.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.ratePct - b.ratePct),
    docs,
    totals: { invoices: live.length, gross, returns },
    warnings,
  };
}

export type GstSection = 'b2b' | 'b2cs' | 'b2cl' | 'hsn' | 'docs';
const rupees = (p: number) => (p / 100).toFixed(2);
const gstDate = (iso: string) =>
  new Date(iso)
    .toLocaleDateString('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })
    .replace(/ /g, '-');

/** One GSTR-1 table as CSV, in the GST offline tool's column layout. */
export function gstCsv(r: GstReturn, section: GstSection): string {
  switch (section) {
    case 'b2b':
      return Papa.unparse({
        fields: [
          'GSTIN/UIN of Recipient',
          'Receiver Name',
          'Invoice Number',
          'Invoice date',
          'Invoice Value',
          'Place Of Supply',
          'Reverse Charge',
          'Applicable % of Tax Rate',
          'Invoice Type',
          'E-Commerce GSTIN',
          'Rate',
          'Taxable Value',
          'Cess Amount',
        ],
        data: r.b2b.map((x) => [
          x.receiverGstin,
          x.receiverName,
          x.invoiceNo,
          gstDate(x.invoiceDate),
          rupees(x.invoiceValuePaise),
          x.placeOfSupply,
          'N',
          '',
          'Regular B2B',
          '',
          x.ratePct,
          rupees(x.taxablePaise),
          '0.00',
        ]),
      });
    case 'b2cs':
      return Papa.unparse({
        fields: [
          'Type',
          'Place Of Supply',
          'Rate',
          'Applicable % of Tax Rate',
          'Taxable Value',
          'Cess Amount',
          'E-Commerce GSTIN',
        ],
        data: r.b2cs.map((x) => [
          'OE',
          x.placeOfSupply,
          x.ratePct,
          '',
          rupees(x.taxablePaise),
          '0.00',
          '',
        ]),
      });
    case 'b2cl':
      return Papa.unparse({
        fields: [
          'Invoice Number',
          'Invoice date',
          'Invoice Value',
          'Place Of Supply',
          'Applicable % of Tax Rate',
          'Rate',
          'Taxable Value',
          'Cess Amount',
          'E-Commerce GSTIN',
        ],
        data: r.b2cl.map((x) => [
          x.invoiceNo,
          gstDate(x.invoiceDate),
          rupees(x.invoiceValuePaise),
          x.placeOfSupply,
          '',
          x.ratePct,
          rupees(x.taxablePaise),
          '0.00',
          '',
        ]),
      });
    case 'hsn':
      return Papa.unparse({
        fields: [
          'HSN',
          'Description',
          'UQC',
          'Total Quantity',
          'Total Value',
          'Rate',
          'Taxable Value',
          'Integrated Tax Amount',
          'Central Tax Amount',
          'State/UT Tax Amount',
          'Cess Amount',
        ],
        data: r.hsn.map((x) => [
          x.hsn,
          x.description,
          x.uqc,
          x.quantity,
          rupees(x.totalValuePaise),
          x.ratePct,
          rupees(x.taxablePaise),
          rupees(x.igstPaise),
          rupees(x.cgstPaise),
          rupees(x.sgstPaise),
          '0.00',
        ]),
      });
    case 'docs':
      return Papa.unparse({
        fields: ['Nature of Document', 'Sr. No. From', 'Sr. No. To', 'Total Number', 'Cancelled'],
        data: r.docs.map((d) => [
          'Invoices for outward supply',
          d.from,
          d.to,
          d.total,
          d.cancelled,
        ]),
      });
  }
}
