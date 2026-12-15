import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import {
  amountInWords,
  type InvoiceDoc,
  renderInvoicePdf,
  renderPackingSlipPdf,
  rupees,
} from '../src';

describe('money formatting', () => {
  it('groups digits the Indian way', () => {
    expect(rupees(0)).toBe('0.00');
    expect(rupees(5)).toBe('0.05');
    expect(rupees(123456)).toBe('1,234.56');
    expect(rupees(1234567890)).toBe('1,23,45,678.90');
  });
  it('spells amounts', () => {
    expect(amountInWords(123456)).toBe(
      'One Thousand Two Hundred Thirty Four Rupees and Fifty Six Paise Only',
    );
    expect(amountInWords(10000000)).toBe('One Lakh Rupees Only');
    expect(amountInWords(0)).toBe('Zero Rupees Only');
  });
});

const invoice: InvoiceDoc = {
  title: 'Tax Invoice',
  invoiceNo: 'BLRN/26-27/00001',
  invoiceDate: '15 Dec 2026',
  orderNo: 'GK-261215-00001',
  shipmentNo: 'GK-261215-00001-1',
  placeOfSupply: 'Karnataka',
  seller: {
    name: 'Gurukulam Store',
    lines: ['1 School Road', 'Bengaluru 560094'],
    gstin: '29AAAAA0000A1Z5',
    state: 'Karnataka',
  },
  buyer: { name: 'Asha Rao', lines: ['12 MG Road', 'Bengaluru 560094'], phone: '+919900000001' },
  lines: [
    {
      description:
        'Mathematics Class 1 — NCERT textbook with a very long name that needs wrapping across lines',
      hsn: '4901',
      quantity: 2,
      unitPricePaise: 19000,
      discountPaise: 3800,
      taxablePaise: 34200,
      gstRateBp: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalPaise: 34200,
    },
    {
      description: 'Blue pens ₹ pack',
      hsn: '9608',
      quantity: 1,
      unitPricePaise: 4500,
      discountPaise: 0,
      taxablePaise: 3814,
      gstRateBp: 1800,
      cgstPaise: 343,
      sgstPaise: 343,
      igstPaise: 0,
      totalPaise: 4500,
    },
  ],
  shipping: {
    hsn: '9965',
    taxablePaise: 3390,
    gstRateBp: 1800,
    cgstPaise: 305,
    sgstPaise: 305,
    igstPaise: 0,
    totalPaise: 4000,
  },
  totals: { taxablePaise: 41404, cgstPaise: 648, sgstPaise: 648, igstPaise: 0, totalPaise: 42700 },
  paymentMode: 'Prepaid (online)',
  footer: 'This is a computer-generated invoice.',
};

describe('pdf renderers', () => {
  it('renders an invoice that parses as a PDF', async () => {
    const bytes = await renderInvoicePdf(invoice);
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
    const parsed = await PDFDocument.load(bytes);
    expect(parsed.getPageCount()).toBe(1);
    expect(parsed.getTitle()).toBe('Tax Invoice BLRN/26-27/00001');
  });

  it('paginates long invoices', async () => {
    const many = { ...invoice, lines: Array.from({ length: 80 }, () => invoice.lines[1]!) };
    const parsed = await PDFDocument.load(await renderInvoicePdf(many));
    expect(parsed.getPageCount()).toBeGreaterThan(1);
  });

  it('renders a packing slip with kit components', async () => {
    const bytes = await renderPackingSlipPdf({
      shipmentNo: 'GK-261215-00001-1',
      orderNo: 'GK-261215-00001',
      date: '15 Dec 2026',
      mode: 'Pickup',
      location: 'Gurukulam BLR North',
      customer: { name: 'Asha Rao', lines: [], phone: '+919900000001' },
      items: [
        {
          code: 'KIT-BLR-NORTH-1',
          title: 'Class 1 kit',
          quantity: 1,
          components: [{ code: 'BOOK-1', title: 'Maths', quantity: 1 }],
        },
        { code: 'ERASER', title: 'Eraser', quantity: 3 },
      ],
      notes: ['Verify the pickup code before handing over.'],
    });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});
