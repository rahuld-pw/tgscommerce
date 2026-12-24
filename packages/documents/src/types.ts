export interface Party {
  name: string;
  lines: string[];
  gstin?: string | null;
  state?: string | null;
  phone?: string | null;
}

export interface InvoiceLine {
  description: string;
  /** Blank when the product has no HSN (D-184). */
  hsn: string | null;
  quantity: number;
  unitPricePaise: number;
  discountPaise: number;
  taxablePaise: number;
  gstRateBp: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
}

export interface InvoiceDoc {
  title: string;
  invoiceNo: string;
  invoiceDate: string;
  orderNo: string;
  shipmentNo: string;
  placeOfSupply: string;
  seller: Party;
  buyer: Party;
  lines: InvoiceLine[];
  /** Delivery charge as a taxable service line, if any. */
  shipping: Omit<
    InvoiceLine,
    'description' | 'quantity' | 'unitPricePaise' | 'discountPaise'
  > | null;
  totals: {
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalPaise: number;
  };
  paymentMode: string;
  footer: string;
}

export interface PackingItem {
  code: string;
  title: string;
  quantity: number;
  components?: { code: string; title: string; quantity: number }[];
}

export interface PackingSlipDoc {
  shipmentNo: string;
  orderNo: string;
  date: string;
  mode: string;
  location: string;
  customer: Party;
  items: PackingItem[];
  notes: string[];
}

/** A priced list of items for another party: purchase orders (D-178) and bulk quotes (D-180). */
export interface ItemListDoc {
  title: string;
  number: string;
  date: string;
  /** Lines under the number, e.g. "Expected by 2027-01-10". */
  meta: string[];
  from: Party;
  to: Party;
  fromLabel: string;
  toLabel: string;
  lines: { code: string; title: string; quantity: number; unitPaise: number; totalPaise: number }[];
  unitLabel: string;
  totalPaise: number;
  totalLabel: string;
  notes: string[];
}
