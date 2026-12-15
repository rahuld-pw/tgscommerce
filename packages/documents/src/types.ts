export interface Party {
  name: string;
  lines: string[];
  gstin?: string | null;
  state?: string | null;
  phone?: string | null;
}

export interface InvoiceLine {
  description: string;
  hsn: string;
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
