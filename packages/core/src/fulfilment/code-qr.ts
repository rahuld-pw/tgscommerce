import { createHmac, timingSafeEqual } from 'node:crypto';
import { type Database, sql } from '@gk/db';
import { decryptCode } from '../checkout/codes';
import { deliveryQrPayload } from './verify';

type CodeKind = 'pickup_code' | 'delivery_otp';

/** What the pickup QR encodes: the store scans it instead of typing the code. */
export const pickupQrPayload = (shipmentNo: string, code: string) =>
  `GKPICKUP:${shipmentNo}:${code}`;

const sign = (pepper: string, body: string) =>
  createHmac('sha256', pepper).update(`code-qr:${body}`).digest('base64url');

/**
 * A signed link token for the QR image in an email (D-183). It names the shipment, the code
 * kind and an expiry, never the code itself; the image route looks up the live code, so a used
 * or expired code shows nothing.
 */
export function codeQrToken(pepper: string, shipmentId: string, kind: CodeKind, expiresAt: Date) {
  const body = Buffer.from(
    `${shipmentId}.${kind === 'pickup_code' ? 'p' : 'd'}.${Math.floor(expiresAt.getTime() / 1000)}`,
  ).toString('base64url');
  return `${body}.${sign(pepper, body)}`;
}

function readToken(pepper: string, token: string, now: Date) {
  const [body, sig] = token.split('.');
  if (!body || !sig || body.length > 120) return null;
  const want = Buffer.from(sign(pepper, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const [shipmentId, k, exp] = Buffer.from(body, 'base64url').toString().split('.');
  if (!shipmentId || !/^[0-9a-f-]{36}$/.test(shipmentId) || (k !== 'p' && k !== 'd')) return null;
  if (!exp || Number(exp) * 1000 < now.getTime()) return null;
  return { shipmentId, kind: (k === 'p' ? 'pickup_code' : 'delivery_otp') as CodeKind };
}

/**
 * The QR text for a signed token, while the code still works: a pickup code once the parcel is
 * ready at the store, a delivery code while the parcel is out for delivery. Null otherwise.
 */
export async function codeQrPayload(
  db: Database,
  pepper: string,
  token: string,
  now = new Date(),
): Promise<string | null> {
  const t = readToken(pepper, token, now);
  if (!t) return null;
  const [r] = (await db.execute(sql`
    select s.shipment_no, s.status, v.code_cipher
      from shipments s
      join verification_codes v on v.shipment_id = s.id
     where s.id = ${t.shipmentId} and v.kind = ${t.kind} and v.consumed_at is null
       and (v.expires_at is null or v.expires_at > ${now.toISOString()}::timestamptz)
     limit 1`)) as unknown as {
    shipment_no: string;
    status: string;
    code_cipher: string | null;
  }[];
  const live = t.kind === 'pickup_code' ? 'ready_for_pickup' : 'out_for_delivery';
  if (!r?.code_cipher || r.status !== live) return null;
  const code = decryptCode(pepper, r.code_cipher);
  if (!code) return null;
  return t.kind === 'pickup_code'
    ? pickupQrPayload(r.shipment_no, code)
    : deliveryQrPayload(r.shipment_no, code);
}
