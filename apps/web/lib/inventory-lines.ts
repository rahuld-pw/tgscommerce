import { invalid } from '@gk/core';

/**
 * Parse a textarea of stock lines: one per row, "SKU code, quantity[, unit cost ₹]".
 * Commas, tabs or semicolons separate fields (so pasting from a spreadsheet works).
 */
export function parseStockLines(text: string): { skuCode: string; quantity: number }[];
export function parseStockLines(
  text: string,
  opts: { withCost: true },
): { skuCode: string; quantity: number; unitCostPaise: number }[];
export function parseStockLines(text: string, opts: { withCost?: boolean } = {}) {
  const out: { skuCode: string; quantity: number; unitCostPaise?: number }[] = [];
  const problems: string[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const [code, qty, cost, ...rest] = line.split(/\s*[,;\t]\s*/);
    const n = Number(qty);
    if (!code || !Number.isInteger(n) || n <= 0 || rest.length) {
      problems.push(
        `Line ${i + 1}: expected "SKU code, quantity${opts.withCost ? ', unit cost' : ''}"`,
      );
      return;
    }
    if (opts.withCost) {
      const c = (cost ?? '0').replace(/[₹\s]/g, '');
      if (!/^\d+(\.\d{1,2})?$/.test(c)) {
        problems.push(`Line ${i + 1}: unit cost must be rupees, e.g. 12.50`);
        return;
      }
      out.push({ skuCode: code, quantity: n, unitCostPaise: Math.round(Number(c) * 100) });
    } else if (cost !== undefined) {
      problems.push(`Line ${i + 1}: expected "SKU code, quantity"`);
    } else out.push({ skuCode: code, quantity: n });
  });
  if (problems.length) throw invalid(problems.join('\n'), { problems });
  if (!out.length) throw invalid('add at least one line');
  return out;
}

/** Read `<prefix><id>` number inputs from a form (empty → null). */
export function readNumberMap(fd: FormData, prefix: string): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const [k, v] of fd.entries()) {
    if (!k.startsWith(prefix) || typeof v !== 'string') continue;
    const s = v.trim();
    out.set(k.slice(prefix.length), s === '' ? null : Number(s));
  }
  return out;
}

export function readTextMap(fd: FormData, prefix: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of fd.entries()) {
    if (k.startsWith(prefix) && typeof v === 'string') out.set(k.slice(prefix.length), v.trim());
  }
  return out;
}
