import { schema, sql, type Tx } from '@gk/db';
import { istParts } from '../time';

/** Indian financial year of an instant, e.g. 2026-12-15 → '26-27', 2027-02-01 → '26-27'. */
export function financialYear(at: Date): string {
  const [y, m] = istParts(at).date.split('-').map(Number) as [number, number];
  const start = m >= 4 ? y : y - 1;
  const yy = (n: number) => String(n % 100).padStart(2, '0');
  return `${yy(start)}-${yy(start + 1)}`;
}

/**
 * Invoice series prefix from the location code: letters/digits only, a leading "GK" dropped,
 * at most 4 characters (GK-BLR-N → BLRN, CWH-BLR → CWHB), so `BLRN/26-27/00001` fits GST's
 * 16-character limit (DECISIONS D-010, D-059).
 */
export function invoicePrefix(locationCode: string): string {
  let s = locationCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.startsWith('GK') && s.length > 4) s = s.slice(2);
  return s.slice(0, 4) || 'INV';
}

export async function nextOrderNo(tx: Tx, now: Date): Promise<string> {
  const date = istParts(now).date.replace(/-/g, '').slice(2);
  const [r] = (await tx.execute<{ n: string }>(
    sql`select nextval('public.order_no_seq')::text as n`,
  )) as unknown as { n: string }[];
  return `GK-${date}-${r!.n.padStart(5, '0')}`;
}

export async function nextInvoiceNo(
  tx: Tx,
  location: { id: string; code: string },
  now: Date,
): Promise<string> {
  const fy = financialYear(now);
  const [r] = (await tx.execute<{ n: number }>(sql`
    insert into ${schema.invoiceSequences} (location_id, fy, last_no) values (${location.id}, ${fy}, 1)
    on conflict (location_id, fy) do update set last_no = invoice_sequences.last_no + 1
    returning last_no as n`)) as unknown as { n: number }[];
  return `${invoicePrefix(location.code)}/${fy}/${String(r!.n).padStart(5, '0')}`;
}

export async function nextTransferNo(tx: Tx): Promise<string> {
  const [r] = (await tx.execute<{ no: string }>(
    sql`select 'TR-' || lpad(nextval('public.stock_transfer_no_seq')::text, 6, '0') as no`,
  )) as unknown as { no: string }[];
  return r!.no;
}
