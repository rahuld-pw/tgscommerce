/**
 * Split `total` paise across `weights` pro rata, largest-remainder rounding, so the parts are
 * integers that sum to exactly `total`. Ties go to the earlier index. All-zero weights split
 * evenly.
 */
export function apportion(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0)
    throw new RangeError(`total must be a non-negative integer, got ${total}`);
  if (weights.length === 0) {
    if (total !== 0) throw new RangeError('cannot apportion a non-zero total over no weights');
    return [];
  }
  for (const w of weights)
    if (!Number.isSafeInteger(w) || w < 0) throw new RangeError('weights must be integers ≥ 0');
  let sum = weights.reduce((a, b) => a + b, 0);
  const ws = sum === 0 ? weights.map(() => 1) : weights;
  if (sum === 0) sum = ws.length;
  // Use BigInt so total × weight cannot lose precision.
  const T = BigInt(total);
  const S = BigInt(sum);
  const parts = ws.map((w) => (T * BigInt(w)) / S);
  const rema = ws.map((w, i) => ({ i, r: (T * BigInt(w)) % S }));
  let left = total - parts.reduce((a, b) => a + Number(b), 0);
  rema.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  const out = parts.map(Number);
  for (let k = 0; left > 0; k++, left--) out[rema[k]!.i]! += 1;
  return out;
}
