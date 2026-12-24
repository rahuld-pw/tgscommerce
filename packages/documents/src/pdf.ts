import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { amountInWords, rupees } from './money';
import type { InvoiceDoc, ItemListDoc, PackingSlipDoc, Party } from './types';

const A4: [number, number] = [595.28, 841.89];
const M = 36;
const GREY = rgb(0.45, 0.45, 0.45);
const LINE = rgb(0.8, 0.8, 0.8);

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

  w.text(inv.title, M, { size: 16, bold: true });
  w.text(`Invoice No: ${inv.invoiceNo}`, 0, { right: A4[0] - M, bold: true });
  w.down(14);
  w.text(`Date: ${inv.invoiceDate}`, 0, { right: A4[0] - M });
  w.down(12);
  w.text(`Order: ${inv.orderNo}   Shipment: ${inv.shipmentNo}`, 0, { right: A4[0] - M });
  w.down(12);
  w.text(`Place of supply: ${inv.placeOfSupply}`, 0, { right: A4[0] - M });
  w.down(20);
  const h = Math.max(
    party(w, 'SOLD BY', inv.seller, M),
    party(w, 'BILL TO / SHIP TO', inv.buyer, 310),
  );
  w.down(h + 20);

  const intra =
    inv.lines.some((l) => l.cgstPaise || l.sgstPaise) || !inv.lines.some((l) => l.igstPaise);
  // Columns: #, description, HSN, qty, rate, discount, taxable, GST%, tax, total
  const cols = {
    n: M,
    desc: M + 18,
    hsn: 250,
    qty: 300,
    rate: 350,
    disc: 395,
    taxable: 445,
    gst: 478,
    tax: 520,
    total: A4[0] - M,
  };
  const header = () => {
    w.rule();
    w.down(12);
    w.text('#', cols.n, { bold: true, size: 8 });
    w.text('Item', cols.desc, { bold: true, size: 8 });
    w.text('HSN', cols.hsn, { bold: true, size: 8 });
    w.text('Qty', 0, { bold: true, size: 8, right: cols.qty });
    w.text('Rate', 0, { bold: true, size: 8, right: cols.rate });
    w.text('Disc.', 0, { bold: true, size: 8, right: cols.disc });
    w.text('Taxable', 0, { bold: true, size: 8, right: cols.taxable });
    w.text('GST', 0, { bold: true, size: 8, right: cols.gst });
    w.text(intra ? 'CGST+SGST' : 'IGST', 0, { bold: true, size: 8, right: cols.tax });
    w.text('Total', 0, { bold: true, size: 8, right: cols.total });
    w.down(6);
    w.rule();
    w.down(12);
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
    const desc = w.wrap(l.description, cols.hsn - cols.desc - 6, 8);
    w.ensure(desc.length * 10 + 6);
    w.text(String(i + 1), cols.n, { size: 8 });
    w.text(l.hsn ?? '', cols.hsn, { size: 8 });
    w.text(String(l.quantity), 0, { size: 8, right: cols.qty });
    w.text(rupees(l.unitPricePaise), 0, { size: 8, right: cols.rate });
    w.text(l.discountPaise ? rupees(l.discountPaise) : '-', 0, { size: 8, right: cols.disc });
    w.text(rupees(l.taxablePaise), 0, { size: 8, right: cols.taxable });
    w.text(pct(l.gstRateBp), 0, { size: 8, right: cols.gst });
    w.text(rupees(l.cgstPaise + l.sgstPaise + l.igstPaise), 0, { size: 8, right: cols.tax });
    w.text(rupees(l.totalPaise), 0, { size: 8, right: cols.total });
    desc.forEach((d, k) => {
      w.text(d, cols.desc, { size: 8 });
      if (k < desc.length - 1) w.down(10);
    });
    w.down(14);
  });
  w.rule();
  w.down(16);

  const t = inv.totals;
  const sumRow = (label: string, v: number, bold = false) => {
    w.ensure(14);
    w.text(label, 0, { right: cols.tax, bold });
    w.text(`Rs. ${rupees(v)}`, 0, { right: cols.total, bold });
    w.down(13);
  };
  sumRow('Taxable value', t.taxablePaise);
  if (intra) {
    sumRow('CGST', t.cgstPaise);
    sumRow('SGST', t.sgstPaise);
  } else sumRow('IGST', t.igstPaise);
  sumRow('Invoice total (incl. GST)', t.totalPaise, true);
  w.down(4);
  for (const l of w.wrap(`Amount in words: ${amountInWords(t.totalPaise)}`, A4[0] - 2 * M)) {
    w.text(l, M);
    w.down(11);
  }
  w.text(`Payment: ${inv.paymentMode}`, M, { color: GREY });
  w.down(24);
  for (const l of w.wrap(inv.footer, A4[0] - 2 * M, 8)) {
    w.ensure(10);
    w.text(l, M, { size: 8, color: GREY });
    w.down(10);
  }
  return doc.save();
}

export async function renderPackingSlipPdf(slip: PackingSlipDoc): Promise<Uint8Array> {
  const { doc, w } = await open();
  doc.setTitle(`Packing slip ${slip.shipmentNo}`);
  w.text('Packing slip', M, { size: 16, bold: true });
  w.text(slip.shipmentNo, 0, { right: A4[0] - M, bold: true, size: 12 });
  w.down(16);
  w.text(`Order ${slip.orderNo} · ${slip.date}`.replace('·', '-'), M);
  w.text(`${slip.mode} from ${slip.location}`, 0, { right: A4[0] - M });
  w.down(22);
  const h = party(w, 'CUSTOMER', slip.customer, M);
  w.down(h + 20);
  w.rule();
  w.down(12);
  w.text('Pick', M, { bold: true, size: 8 });
  w.text('Code', M + 30, { bold: true, size: 8 });
  w.text('Item', M + 130, { bold: true, size: 8 });
  w.text('Qty', 0, { bold: true, size: 8, right: A4[0] - M });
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
  for (const it of slip.items) {
    w.ensure(14);
    box();
    w.text(it.code, M + 30, { size: 9 });
    w.text(it.title, M + 130, { size: 9, bold: !!it.components?.length });
    w.text(String(it.quantity), 0, { size: 9, right: A4[0] - M, bold: true });
    w.down(14);
    for (const c of it.components ?? []) {
      w.ensure(12);
      box();
      w.text(c.code, M + 42, { size: 8, color: GREY });
      w.text(c.title, M + 142, { size: 8 });
      w.text(String(c.quantity), 0, { size: 8, right: A4[0] - M });
      w.down(12);
    }
  }
  w.rule();
  w.down(16);
  for (const n of slip.notes) {
    for (const l of w.wrap(n, A4[0] - 2 * M)) {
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
