import { shortDate } from './catalog-format';

/** "15 Dec 2026, 4:05 pm" in IST. */
export function placedText(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
}

export function etaRange(min: string | null, max: string | null): string {
  if (!min) return '';
  return !max || max === min ? shortDate(min) : `${shortDate(min)} – ${shortDate(max)}`;
}

/** What the pickup QR encodes: the store scans it instead of typing the code. */
export const pickupQrPayload = (shipmentNo: string, code: string) =>
  `GKPICKUP:${shipmentNo}:${code}`;
