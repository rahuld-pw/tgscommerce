import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { amountInWords, rupees } from './money';
import type { InvoiceDoc, ItemListDoc, PackingSlipDoc, Party } from './types';

const A4: [number, number] = [595.28, 841.89];
const M = 36;
const GREY = rgb(0.45, 0.45, 0.45);
const LINE = rgb(0.85, 0.85, 0.85);
const BRAND = rgb(0.624, 0.294, 0.035);
const SHADE = rgb(0.973, 0.957, 0.937);

/** Standard fonts only cover WinAnsi; replace anything else so drawing never throws. */
const safe = (s: string) =>
  s
    .replace(/₹/g, 'Rs.')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

class Writer {
  page: PDFPage;
  y: number;
  constructor(
    private doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
  ) {
    this.page = doc.addPage(A4);
    this.y = A4[1] - M;
  }
  ensure(h: number) {
    if (this.y - h < M + 24) {
      this.page = this.doc.addPage(A4);
      this.y = A4[1] - M;
    }
  }
  text(
    s: string,
    x: number,
    opts: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; right?: number } = {},
  ) {
    const size = opts.size ?? 9;
    const f = opts.bold ? this.bold : this.font;
    const t = safe(s);
    const w = f.widthOfTextAtSize(t, size);
    this.page.drawText(t, {
      x: opts.right !== undefined ? opts.right - w : x,
      y: this.y,
      size,
      font: f,
      color: opts.color ?? rgb(0, 0, 0),
    });
  }
  /** The largest size (down to 6) at which `s` fits in `width`. */
  fit(s: string, width: number, size: number, bold = false): number {
    const f = bold ? this.bold : this.font;
    const tw = f.widthOfTextAtSize(safe(s), size);
    return tw <= width ? size : Math.max(6, Math.floor(((size * width) / tw) * 10) / 10);
  }
  /** Wrap to width; returns the lines. */
  wrap(s: string, width: number, size = 9): string[] {
    const words = safe(s).split(/\s+/);
    const out: string[] = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (this.font.widthOfTextAtSize(next, size) > width && cur) {
        out.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }
  /** Break a code (SKU, ISBN) into lines that fit, after hyphens or slashes, else anywhere. */
  wrapCode(s: string, width: number, size = 9): string[] {
    const fits = (x: string) => this.font.widthOfTextAtSize(x, size) <= width;
    const parts = safe(s).split(/(?<=[-/_])/);
    const out: string[] = [];
    let cur = '';
    for (const p of parts) {
      if (fits(cur + p)) {
        cur += p;
        continue;
      }
      if (cur) out.push(cur);
      cur = '';
      for (const ch of p) {
        if (!fits(cur + ch) && cur) {
          out.push(cur);
          cur = '';
        }
        cur += ch;
      }
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }
  rule() {
    this.page.drawLine({
      start: { x: M, y: this.y },
      end: { x: A4[0] - M, y: this.y },
      thickness: 0.5,
      color: LINE,
    });
  }
  down(h: number) {
    this.y -= h;
  }
}

async function open() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { doc, w: new Writer(doc, font, bold) };
}

function party(w: Writer, title: string, p: Party, x: number) {
  const startY = w.y;
  w.text(title, x, { size: 8, color: GREY });
  w.down(12);
  w.text(p.name, x, { bold: true });
  for (const l of p.lines.filter(Boolean)) {
    w.down(11);
    w.text(l, x);
  }
  if (p.phone) {
    w.down(11);
    w.text(`Phone: ${p.phone}`, x);
  }
  if (p.state) {
    w.down(11);
    w.text(`State: ${p.state}`, x);
  }
  if (p.gstin) {
    w.down(11);
    w.text(`GSTIN: ${p.gstin}`, x, { bold: true });
  }
  const used = startY - w.y;
  w.y = startY;
  return used;
}

const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 2 : 0)}%`;

export async function renderInvoicePdf(inv: InvoiceDoc): Promise<Uint8Array> {
  const { doc, w } = await open();
  doc.setTitle(`${inv.title} ${inv.invoiceNo}`);
  doc.setCreator('Gurukulam Store');
  const R = A4[0] - M;

  // Title band.
  w.page.drawRectangle({ x: 0, y: A4[1] - 6, width: A4[0], height: 6, color: BRAND });
  w.text(inv.title, M, { size: 16, bold: true, color: BRAND });
  w.text(`Invoice No: ${inv.invoiceNo}`, 0, { right: R, bold: true });
  w.down(14);
  w.text(`Date: ${inv.invoiceDate}`, 0, { right: R });
  w.down(12);
  w.text(`Order: ${inv.orderNo}`, 0, { right: R });
  w.down(12);
  w.text(`Shipment: ${inv.shipmentNo}`, 0, { right: R });
  w.down(12);
  w.text(`Place of supply: ${inv.placeOfSupply}`, 0, { right: R });
  w.down(20);
  const h = Math.max(
    party(w, 'SOLD BY', inv.seller, M),
    party(w, 'BILL TO / SHIP TO', inv.buyer, 310),
  );
  w.down(h + 22);

  const intra =
    inv.lines.some((l) => l.cgstPaise || l.sgstPaise) || !inv.lines.some((l) => l.igstPaise);
  // Each column has a start (`x`) and an end (`r`); numbers are right-aligned at `r` and shrink
  // to fit, so large amounts never run into the next column.
  const cols = {
    n: { x: M + 2, r: M + 16 },
    desc: { x: M + 18, r: 190 },
    hsn: { x: 194, r: 236 },
    qty: { x: 238, r: 260 },
    rate: { x: 262, r: 314 },
    disc: { x: 316, r: 364 },
    taxable: { x: 366, r: 422 },
    gst: { x: 424, r: 448 },
    tax: { x: 450, r: 502 },
    total: { x: 504, r: R - 2 },
  } as const;
  type Col = keyof typeof cols;
  const cell = (s: string, c: Col, o: { bold?: boolean; left?: boolean; size?: number } = {}) => {
    const { x, r } = cols[c];
    const size = w.fit(s, r - x, o.size ?? 8, o.bold);
    w.text(s, x, { size, bold: o.bold, ...(o.left ? {} : { right: r }) });
  };
  const header = () => {
    w.ensure(40);
    w.page.drawRectangle({ x: M, y: w.y - 8, width: R - M, height: 20, color: SHADE });
    w.down(4);
    cell('#', 'n', { bold: true, left: true });
    cell('Item', 'desc', { bold: true, left: true });
    cell('HSN', 'hsn', { bold: true, left: true });
    cell('Qty', 'qty', { bold: true });
    cell('Rate', 'rate', { bold: true });
    cell('Disc.', 'disc', { bold: true });
    cell('Taxable', 'taxable', { bold: true });
    cell('GST', 'gst', { bold: true });
    cell(intra ? 'CGST+SGST' : 'IGST', 'tax', { bold: true });
    cell('Total', 'total', { bold: true });
    w.down(22);
  };
  header();
  const rows = [
    ...inv.lines.map((l) => l),
    ...(inv.shipping && inv.shipping.totalPaise > 0
      ? [
          {
            ...inv.shipping,
            description: 'Delivery charges',
            quantity: 1,
            unitPricePaise: inv.shipping.totalPaise,
            discountPaise: 0,
          },
        ]
      : []),
  ];
  rows.forEach((l, i) => {
    const desc = w.wrap(l.description, cols.desc.r - cols.desc.x, 8);
    const rowH = desc.length * 10 + 8;
    if (w.y - rowH < M + 24) {
      w.ensure(rowH + 40);
      header();
    }
    cell(String(i + 1), 'n', { left: true });
    cell(l.hsn ?? '', 'hsn', { left: true });
    cell(String(l.quantity), 'qty');
    cell(rupees(l.unitPricePaise), 'rate');
    cell(l.discountPaise ? rupees(l.discountPaise) : '-', 'disc');
    cell(rupees(l.taxablePaise), 'taxable');
    cell(pct(l.gstRateBp), 'gst');
    cell(rupees(l.cgstPaise + l.sgstPaise + l.igstPaise), 'tax');
    cell(rupees(l.totalPaise), 'total');
    desc.forEach((d, k) => {
      w.text(d, cols.desc.x, { size: 8 });
      if (k < desc.length - 1) w.down(10);
    });
    w.down(8);
    w.rule();
    w.down(12);
  });
  w.down(6);

  // Totals: labels and amounts in their own columns inside a shaded box on the right.
  const t = inv.totals;
  const sums: [string, number, boolean][] = [
    ['Taxable value', t.taxablePaise, false],
    ...((intra
      ? [
          ['CGST', t.cgstPaise, false],
          ['SGST', t.sgstPaise, false],
        ]
      : [['IGST', t.igstPaise, false]]) as [string, number, boolean][]),
    ['Invoice total (incl. GST)', t.totalPaise, true],
  ];
  const boxH = sums.length * 15 + 8;
  w.ensure(boxH + 10);
  const boxX = 330;
  w.page.drawRectangle({
    x: boxX,
    y: w.y - boxH + 10,
    width: R - boxX,
    height: boxH,
    color: SHADE,
  });
  w.down(2);
  sums.forEach(([label, v, bold], k) => {
    if (k === sums.length - 1) {
      w.page.drawLine({
        start: { x: boxX + 8, y: w.y + 10 },
        end: { x: R - 8, y: w.y + 10 },
        thickness: 0.5,
        color: LINE,
      });
    }
    w.text(label, boxX + 10, { bold, size: bold ? 9.5 : 9 });
    const amount = `Rs. ${rupees(v)}`;
    w.text(amount, 0, { right: R - 10, bold, size: w.fit(amount, 110, bold ? 9.5 : 9, bold) });
    w.down(15);
  });
  w.down(14);
  for (const l of w.wrap(`Amount in words: ${amountInWords(t.totalPaise)}`, R - M)) {
    w.ensure(12);
    w.text(l, M);
    w.down(12);
  }
  w.text(`Payment: ${inv.paymentMode}`, M, { color: GREY });
  w.down(24);
  for (const l of w.wrap(inv.footer, R - M, 8)) {
    w.ensure(10);
    w.text(l, M, { size: 8, color: GREY });
    w.down(10);
  }
  return doc.save();
}

export async function renderPackingSlipPdf(slip: PackingSlipDoc): Promise<Uint8Array> {
  const { doc, w } = await open();
  doc.setTitle(`Packing slip ${slip.shipmentNo}`);
  const R = A4[0] - M;
  w.text('Packing slip', M, { size: 16, bold: true });
  w.text(slip.shipmentNo, 0, { right: R, bold: true, size: w.fit(slip.shipmentNo, 220, 12, true) });
  w.down(18);
  // One fact per line: long store names no longer run into the order number.
  w.text(`Order ${slip.orderNo} - ${slip.date}`, M);
  w.down(12);
  for (const l of w.wrap(`${slip.mode} from ${slip.location}`, R - M)) {
    w.text(l, M, { color: GREY });
    w.down(12);
  }
  w.down(10);
  const h = party(w, 'CUSTOMER', slip.customer, M);
  w.down(h + 20);
  w.rule();
  w.down(12);
  // Columns: [box 0-20] [code 24-150] [item 156-(R-44)] [qty right-aligned at R].
  const COL_CODE = M + 24;
  const COL_ITEM = M + 156;
  const CODE_W = COL_ITEM - COL_CODE - 8;
  const ITEM_W = R - 44 - COL_ITEM;
  w.text('Pick', M, { bold: true, size: 8 });
  w.text('Code', COL_CODE, { bold: true, size: 8 });
  w.text('Item', COL_ITEM, { bold: true, size: 8 });
  w.text('Qty', 0, { bold: true, size: 8, right: R });
  w.down(6);
  w.rule();
  w.down(14);
  const box = () =>
    w.page.drawRectangle({
      x: M,
      y: w.y - 2,
      width: 9,
      height: 9,
      borderColor: GREY,
      borderWidth: 0.7,
    });
  const row = (
    code: string,
    title: string,
    qty: number,
    o: { size: number; indent: number; bold?: boolean; grey?: boolean },
  ) => {
    const lines = w.wrap(title, ITEM_W - o.indent, o.size);
    const codes = w.wrapCode(code, CODE_W - o.indent, o.size);
    const lh = o.size + 3;
    const rows = Math.max(lines.length, codes.length);
    w.ensure(rows * lh + 4);
    box();
    w.text(String(qty), 0, { size: o.size, right: R, bold: !o.grey });
    const top = w.y;
    codes.forEach((l, i) => {
      w.y = top - i * lh;
      w.text(l, COL_CODE + o.indent, { size: o.size, color: o.grey ? GREY : undefined });
    });
    lines.forEach((l, i) => {
      w.y = top - i * lh;
      w.text(l, COL_ITEM + o.indent, { size: o.size, bold: o.bold });
    });
    w.y = top - (rows - 1) * lh;
    w.down(lh + 4);
  };
  for (const it of slip.items) {
    row(it.code, it.title, it.quantity, { size: 9, indent: 0, bold: !!it.components?.length });
    for (const c of it.components ?? [])
      row(c.code, c.title, c.quantity, { size: 8, indent: 12, grey: true });
  }
  w.rule();
  w.down(16);
  for (const n of slip.notes) {
    for (const l of w.wrap(n, R - M)) {
      w.ensure(11);
      w.text(l, M);
      w.down(11);
    }
  }
  return doc.save();
}

/** Purchase order or bulk quote: two parties, priced lines and a total. */
export async function renderItemListPdf(d: ItemListDoc): Promise<Uint8Array> {
  const { doc, w } = await open();
  doc.setTitle(`${d.title} ${d.number}`);
  const R = A4[0] - M;
  w.text(d.title, M, { size: 16, bold: true });
  w.text(d.number, 0, { right: R, bold: true, size: 12 });
  w.down(16);
  w.text(d.date, M);
  for (const m of d.meta) {
    w.text(m, 0, { right: R });
    w.down(11);
  }
  w.down(14);
  const h1 = party(w, d.fromLabel, d.from, M);
  const h2 = party(w, d.toLabel, d.to, A4[0] / 2);
  w.down(Math.max(h1, h2) + 20);
  w.rule();
  w.down(12);
  const colQty = R - 170;
  const colUnit = R - 90;
  w.text('Code', M, { bold: true, size: 8 });
  w.text('Item', M + 100, { bold: true, size: 8 });
  w.text('Qty', 0, { bold: true, size: 8, right: colQty });
  w.text(d.unitLabel, 0, { bold: true, size: 8, right: colUnit });
  w.text('Amount', 0, { bold: true, size: 8, right: R });
  w.down(6);
  w.rule();
  w.down(14);
  for (const l of d.lines) {
    const title = w.wrap(l.title, colQty - (M + 100) - 40);
    w.ensure(12 * title.length + 2);
    w.text(l.code, M, { size: 8 });
    w.text(String(l.quantity), 0, { size: 9, right: colQty });
    w.text(rupees(l.unitPaise), 0, { size: 9, right: colUnit });
    w.text(rupees(l.totalPaise), 0, { size: 9, right: R });
    for (const t of title) {
      w.text(t, M + 100, { size: 9 });
      w.down(12);
    }
    w.down(2);
  }
  w.rule();
  w.down(16);
  w.text(d.totalLabel, 0, { right: colUnit, bold: true });
  w.text(rupees(d.totalPaise), 0, { right: R, bold: true });
  w.down(12);
  w.text(amountInWords(d.totalPaise), 0, { right: R, size: 8, color: GREY });
  w.down(22);
  for (const n of d.notes) {
    for (const l of w.wrap(n, A4[0] - 2 * M)) {
      w.ensure(11);
      w.text(l, M);
      w.down(11);
    }
  }
  return doc.save();
}
