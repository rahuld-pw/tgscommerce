/** Integer paise helpers. All inputs and outputs are integers; rounding is half-up. */
export function assertPaise(n: number, name = 'amount'): void {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(`${name} must be a non-negative integer number of paise, got ${n}`);
}

/** round(a * num / den), half-up, for non-negative integers. */
export function mulDiv(a: number, num: number, den: number): number {
  if (den === 0) throw new RangeError('division by zero');
  return Math.floor((a * num * 2 + den) / (den * 2));
}

/** Percentage in basis points (1000 = 10%) of an amount, half-up. */
export function percentOf(amountPaise: number, bp: number): number {
  return mulDiv(amountPaise, bp, 10_000);
}

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}
