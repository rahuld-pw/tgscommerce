import { mulDiv } from './money';

export interface GstBreakup {
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

export function assertRateBp(rateBp: number): void {
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 2800)
    throw new RangeError(`GST rate must be 0..2800 bp, got ${rateBp}`);
}

/**
 * Split a GST-inclusive amount. taxable = round(gross × 10000 / (10000 + rate)), tax = the rest.
 * Intra-state tax is split CGST/SGST with any odd paisa on CGST; inter-state is all IGST.
 */
export function gstBreakup(grossPaise: number, rateBp: number, intraState: boolean): GstBreakup {
  assertRateBp(rateBp);
  const taxablePaise = mulDiv(grossPaise, 10_000, 10_000 + rateBp);
  const tax = grossPaise - taxablePaise;
  if (!intraState) return { taxablePaise, cgstPaise: 0, sgstPaise: 0, igstPaise: tax };
  const sgstPaise = Math.floor(tax / 2);
  return { taxablePaise, cgstPaise: tax - sgstPaise, sgstPaise, igstPaise: 0 };
}

/** Seller state equals place of supply (case and spacing ignored). */
export function isIntraState(sellerState: string, placeOfSupplyState: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(sellerState) === norm(placeOfSupplyState);
}
