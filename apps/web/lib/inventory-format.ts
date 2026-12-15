import type { MovementType } from '@gk/validators';
import { t } from './i18n';

/** "17 Dec, 3:05 pm" in IST. */
export function dateTime(d: Date | string): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(d));
}

/** "+3", "−2", "0" (true minus sign). */
export function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
}

export const movementLabel = (type: MovementType) => t.inventory.movementType[type];

export type InvStatus = keyof typeof t.inventory.status;
export function statusTone(s: InvStatus): 'neutral' | 'success' | 'warning' | 'info' {
  if (s === 'received' || s === 'approved') return 'success';
  if (s === 'requested' || s === 'submitted' || s === 'draft') return 'warning';
  if (s === 'dispatched') return 'info';
  return 'neutral';
}
