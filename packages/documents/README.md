# @gk/documents

Pure renderers: data in, PDF bytes out (pdf-lib, standard fonts, no I/O).

- `renderInvoicePdf(doc)`: GST tax invoice per shipment (seller GSTIN, invoice number, place of
  supply, HSN, taxable value, CGST/SGST or IGST per line, delivery charge, totals in words).
- `renderPackingSlipPdf(doc)`: picking list per shipment (kit components listed under the kit).

Standard PDF fonts have no ₹ glyph, so amounts print as `Rs. 1,234.00`. `@gk/core` builds the
input (`invoiceDocument`, `packingSlipDocument`); the web app serves the files.
