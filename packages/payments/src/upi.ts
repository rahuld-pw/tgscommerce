/**
 * UPI collect-at-desk QR (D-155). Any UPI app (GPay, PhonePe, Paytm, BHIM) opens a
 * `upi://pay` link with the payee, amount and note filled in. No provider call and no
 * confirmation reaches us: staff check the payment on their phone and type its reference.
 */
const VPA = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

export function isUpiVpa(v: unknown): v is string {
  return typeof v === 'string' && VPA.test(v);
}

export interface UpiPayInput {
  vpa: string;
  payeeName: string;
  amountPaise: number;
  /** Shown in the payer's app, e.g. the shipment number. At most 50 characters. */
  note: string;
  /** Our reference for the payment (tr), letters, digits and dashes. */
  reference?: string | null;
}

export function upiPayUri(input: UpiPayInput): string {
  if (!isUpiVpa(input.vpa)) throw new Error('not a UPI id');
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0)
    throw new Error('amount must be positive paise');
  const rupees = `${Math.floor(input.amountPaise / 100)}.${String(input.amountPaise % 100).padStart(2, '0')}`;
  const params: [string, string][] = [
    ['pa', input.vpa],
    ['pn', input.payeeName.trim().slice(0, 50) || input.vpa],
    ['am', rupees],
    ['cu', 'INR'],
    ['tn', input.note.trim().slice(0, 50)],
  ];
  const tr = input.reference?.replace(/[^A-Za-z0-9-]/g, '').slice(0, 35);
  if (tr) params.push(['tr', tr]);
  return `upi://pay?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
